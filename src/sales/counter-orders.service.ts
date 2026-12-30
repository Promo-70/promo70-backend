import { Inject, Injectable, Optional } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import {
  CreditOverrideRejectedError,
  CreditService,
  type CreditApproval,
} from '../credit/credit.service.js';
import type { CreditOverrideInput } from '../credit/credit.types.js';
import {
  Prisma,
  type Invoice,
  type Payment,
  type Sale,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  InventoryService,
  type ReservedIssue,
} from '../inventory/inventory.service.js';
import { RateService } from '../pricing/rate.service.js';
import {
  COUNTER_ORDERS_REPOSITORY,
  type CounterOrder,
  type CounterOrdersRepository,
  type CounterPayment,
  type PosSessionRow,
} from './counter-orders.repository.js';
import {
  priceListForbidden,
  QuotesService,
  withListOverride,
} from './quotes.service.js';
import {
  caracasDay,
  counterPaymentFields,
  invoiceNumber,
  paymentBalance,
  quoteLines,
  saleNumber,
  usdEquivalent,
  type CounterPaymentInput,
  type QuoteLineInput,
} from './sales.rules.js';

export interface CounterOrderInput {
  publicId?: string | null;
  customerId?: bigint | null;
  posSessionId?: bigint | null;
  lines?: QuoteLineInput[] | null;
  /** A list compatible with the customer instead of their default one (sales.priceList.override). */
  priceListId?: bigint | null;
}

export interface ConfirmCounterOrderOptions {
  isCredit?: boolean | null;
  creditOverride?: CreditOverrideInput | null;
  canOverrideCredit?: boolean;
}

const STATUSES = ['QUOTATION', 'CONFIRMED', 'CANCELLED'] as const;
const CONFIRM_TIMEOUT_MS = 30_000;

/**
 * Counter sales (GC-03). The seller builds the order on an OPEN POS session, priced by the server
 * with the customer's list and the official rate (it is a QUOTATION with that session: a draft). The
 * cashier collects one or more payments (USD, VES, electronic), each VERIFIED as it is taken and
 * worth its USD equivalent at the rate of the day. Confirming needs the payments to match the
 * total to the cent; then, in one transaction, the units leave the POS warehouse in the single
 * stock-out, the order becomes CONFIRMED and handed over, and the FC receipt is issued. Confirming
 * again returns the order: no second stock-out nor receipt.
 */
@Injectable()
export class CounterOrdersService {
  constructor(
    @Inject(COUNTER_ORDERS_REPOSITORY)
    private readonly repo: CounterOrdersRepository,
    private readonly quotes: QuotesService,
    private readonly inventory: InventoryService,
    private readonly rates: RateService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Optional() private readonly credit?: CreditService,
  ) {}

  list(
    status: string | null | undefined,
    skip?: number | null,
    take?: number | null,
  ): Promise<Sale[]> {
    const value = status?.trim().toUpperCase() || null;
    if (value && !(STATUSES as readonly string[]).includes(value))
      throw validationError('status', 'INVALID');
    const p = page(skip, take);
    return this.repo.list(
      value as (typeof STATUSES)[number] | null,
      p.skip,
      p.take,
    );
  }

  async find(publicId: string): Promise<CounterOrder> {
    const order = await this.repo.findByPublicId(publicId);
    if (!order || order.posSessionId == null) throw notFoundError();
    return order;
  }

  async payments(publicId: string): Promise<Payment[]> {
    return this.repo.payments((await this.find(publicId)).id);
  }

  async invoices(publicId: string): Promise<Invoice[]> {
    return this.repo.invoices((await this.find(publicId)).id);
  }

  /**
   * A draft on an open session, idempotent by publicId (same customer, session, lines and chosen list).
   * `canChoosePriceList` (sales.priceList.override, from the resolver) allows `priceListId`.
   */
  async create(
    input: CounterOrderInput,
    actor: AuditActor,
    canChoosePriceList = false,
  ): Promise<Sale> {
    if (!input.publicId) throw validationError('publicId', 'REQUIRED');
    if (input.customerId == null)
      throw validationError('customerId', 'REQUIRED');
    if (input.posSessionId == null)
      throw validationError('posSessionId', 'REQUIRED');
    const publicId = input.publicId;
    const customerId = input.customerId;
    const lines = quoteLines(input.lines);
    const requestedList = input.priceListId ?? null;
    if (requestedList != null && !canChoosePriceList)
      throw priceListForbidden();
    const session = await this.openSession(input.posSessionId);
    const draft = await this.quotes.draft(
      customerId,
      lines,
      new Date(),
      requestedList,
    );
    const { sale } = draft;

    return this.transactions.run((tx) =>
      idempotent(publicId, {
        find: () => this.repo.findByPublicId(publicId, tx),
        same: (existing) =>
          existing.posSessionId === session.id &&
          existing.customerId === customerId &&
          existing.lines.length === lines.length &&
          (requestedList == null || existing.priceListId === requestedList) &&
          lines.every((l) =>
            existing.lines.some(
              (e) => e.productId === l.productId && l.qty.equals(e.qty),
            ),
          ),
        create: async () => {
          const order = await this.repo.create(tx, {
            ...sale,
            publicId,
            orderNumber: saleNumber(await this.repo.nextSaleSequence(tx)),
            sellerId: actor.userId,
            posSessionId: session.id,
          });
          await this.audit.record(
            actor,
            {
              action: 'CREATE',
              entityName: 'Sale',
              entityPublicId: order.publicId,
              newValues: withListOverride(
                {
                  orderNumber: order.orderNumber,
                  channel: 'COUNTER',
                  posSessionId: session.id.toString(),
                  priceListId: sale.priceListId,
                  totalUsd: sale.totalUsd,
                  totalVes: sale.totalVes,
                  exchangeRateVes: sale.exchangeRateVes,
                },
                draft,
              ),
            },
            tx,
          );
          return order;
        },
      }),
    );
  }

  /**
   * A payment collected at the till for a draft: VERIFIED by the cashier, worth its USD equivalent
   * at the official rate of the day (the client never sends a rate). It cannot take the payments
   * above the total. Idempotent by publicId.
   */
  async registerPayment(
    input: CounterPaymentInput,
    actor: AuditActor,
  ): Promise<CounterPayment> {
    if (input.paymentMethodId == null)
      throw validationError('paymentMethodId', 'REQUIRED');
    const method = await this.repo.paymentMethod(input.paymentMethodId);
    if (!method || !method.isActive)
      throw validationError('paymentMethodId', 'INVALID');
    const fields = counterPaymentFields(input, method.requiresReference);
    const found = await this.find(fields.orderPublicId);

    const rate = await this.rates.current();
    if (!rate)
      throw new GraphQLError(t('errors.sales.noRate'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
      });
    const rateValue = new Prisma.Decimal(rate.rateValue.toString());
    const usd = usdEquivalent(
      fields.amountOriginal,
      method.inBaseCurrency,
      rateValue,
    );

    return this.transactions.run(async (tx) => {
      const existing = await this.repo.findPayment(fields.publicId, tx);
      if (existing) {
        if (
          existing.saleIds.includes(found.id) &&
          existing.paymentMethodId === method.id &&
          new Prisma.Decimal(existing.amountOriginal.toString()).equals(
            fields.amountOriginal,
          )
        )
          return existing;
        throw conflictError(
          'publicId',
          t('errors.transaction.idempotencyMismatch'),
        );
      }
      // The order is locked: two cashiers cannot both fill the last part of the total.
      await this.repo.lock(tx, found.id);
      const order = (await this.repo.findById(tx, found.id))!;
      if (order.status !== 'QUOTATION')
        throw conflictError('orderPublicId', t('errors.sales.notDraft'));
      await this.openSession(order.posSessionId!, tx);
      const balance = paymentBalance(order.totalUsd.toString(), [
        ...(await this.repo.appliedUsd(tx, order.id)),
        usd,
      ]);
      if (balance.paid.gt(balance.total)) throw mismatch(balance);

      const payment = await this.repo.createPayment(tx, {
        publicId: fields.publicId,
        partnerId: order.customerId,
        paymentMethodId: method.id,
        posSessionId: order.posSessionId!,
        currencyId: method.currencyId,
        rateId: rate.id,
        exchangeRateVes: rateValue.toFixed(6),
        amountOriginal: fields.amountOriginal.toFixed(2),
        amountUsdEquivalent: usd.toFixed(2),
        referenceNumber: fields.referenceNumber,
        paymentDate: new Date(),
        cashierId: actor.userId,
        saleId: order.id,
        amountAppliedUsd: usd.toFixed(2),
      });
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'Payment',
          entityPublicId: payment.publicId,
          newValues: {
            orderPublicId: order.publicId,
            status: payment.status,
            amountOriginal: fields.amountOriginal.toFixed(2),
            amountUsdEquivalent: usd.toFixed(2),
            exchangeRateVes: rateValue.toFixed(6),
            referenceNumber: fields.referenceNumber,
          },
        },
        tx,
      );
      return payment;
    });
  }

  /**
   * Confirms a draft whose payments match its total to the cent: the units leave the POS warehouse
   * in the single stock-out, the order becomes CONFIRMED (handed over) and the FC receipt is
   * issued, all in one transaction. A line without enough stock answers CONFLICT on lines.<i>.qty
   * and nothing changes. Confirming again returns the order.
   */
  async confirm(
    publicId: string,
    actor: AuditActor,
    options?: ConfirmCounterOrderOptions,
  ): Promise<Sale> {
    const found = await this.find(publicId);
    try {
      return await this.transactions.run(
        (tx) => this.confirmLocked(tx, found.id, actor, options),
        // Stock-out, receipt, credit check and audit in one go; a concurrent confirmation waits for the lock.
        { timeoutMs: CONFIRM_TIMEOUT_MS },
      );
    } catch (error) {
      if (error instanceof CreditOverrideRejectedError && this.credit) {
        await this.credit.recordCreditRejection(actor, error);
        throw error.gqlError;
      }
      throw error;
    }
  }

  private async confirmLocked(
    tx: Tx,
    id: bigint,
    actor: AuditActor,
    options?: ConfirmCounterOrderOptions,
  ): Promise<Sale> {
    await this.repo.lock(tx, id);
    const order = (await this.repo.findById(tx, id))!;
    if (order.status === 'CONFIRMED') return order;
    if (order.status !== 'QUOTATION')
      throw conflictError('status', t('errors.sales.notDraft'));
    const session = await this.openSession(order.posSessionId!, tx);
    const now = new Date();
    const isCredit = Boolean(options?.isCredit || options?.creditOverride);

    let creditApproval: CreditApproval | null = null;
    const balance = paymentBalance(
      order.totalUsd.toString(),
      await this.repo.appliedUsd(tx, order.id),
    );
    const paidUsd = balance.paid.toFixed(2);

    if (isCredit) {
      if (!this.credit) {
        throw new GraphQLError('CreditService is not configured', {
          extensions: { code: 'INTERNAL_SERVER_ERROR' },
        });
      }
      // Only what was not paid at the till is financed: it is the amount checked against the
      // limit, the order's balanceDueUsd and what the customer's balance grows by. A sale already
      // paid in full has nothing to finance.
      const financed = balance.total.minus(balance.paid);
      if (financed.lte(0)) throw validationError('isCredit', 'INVALID');
      creditApproval = await this.credit.assertWithinLimit(
        order.customerId,
        financed,
        tx,
        {
          actor,
          salePublicId: order.publicId,
          asOf: now,
          canOverride: Boolean(options?.canOverrideCredit),
          override: options?.creditOverride ?? null,
        },
      );
    } else if (!balance.exact) {
      throw mismatch(balance);
    }

    await this.issueStock(tx, order, session, actor);
    if (
      !(await this.repo.confirm(tx, order.id, {
        confirmedAt: now,
        deliveredBy: actor.userId,
        credit: creditApproval,
      }))
    )
      throw conflictError('status', t('errors.sales.notDraft'));
    const invoice = await this.repo.createInvoice(tx, {
      documentNumber: invoiceNumber(await this.repo.nextInvoiceSequence(tx)),
      saleId: order.id,
      partnerId: order.customerId,
      issueDate: caracasDay(now),
      rateId: order.rateId,
      rate: order.exchangeRateVes.toString(),
      totalUsd: order.totalUsd.toString(),
      totalVes: order.totalVes.toString(),
      lines: order.lines.map((l) => ({
        productId: l.productId,
        qty: l.qty,
        unitPriceUsd: l.unitPriceUsd,
        subtotalUsd: l.subtotalUsd,
        taxId: l.taxId,
        taxAmountUsd: l.taxAmountUsd,
        totalUsd: new Prisma.Decimal(l.subtotalUsd)
          .plus(l.taxAmountUsd)
          .toFixed(2),
      })),
    });
    await this.audit.record(
      actor,
      {
        action: 'CONFIRM',
        entityName: 'Sale',
        entityPublicId: order.publicId,
        oldValues: { status: order.status },
        newValues: {
          status: 'CONFIRMED',
          fulfillmentStatus: 'DELIVERED',
          invoice: invoice.documentNumber,
          totalUsd: new Prisma.Decimal(order.totalUsd).toFixed(2),
          paidUsd,
          isCreditSale: isCredit,
          ...(creditApproval
            ? {
                dueDate: creditApproval.dueDate.toISOString().slice(0, 10),
                balanceDueUsd: creditApproval.balanceDueUsd,
                creditOverrideReason: creditApproval.creditOverrideReason,
              }
            : {}),
        },
        reason: creditApproval?.creditOverrideReason ?? undefined,
      },
      tx,
    );
    return (await this.repo.findById(tx, order.id))!;
  }

  /** Takes every line from the POS warehouse's free stock and issues the single OUTGOING_SALE. */
  private async issueStock(
    tx: Tx,
    order: CounterOrder,
    session: PosSessionRow,
    actor: AuditActor,
  ) {
    const items: ReservedIssue[] = [];
    // Lines in product order, so two sales of the same products lock quants in the same order.
    const ordered = order.lines
      .map((line, index) => ({ line, index }))
      .sort((a, b) =>
        a.line.productId < b.line.productId
          ? -1
          : a.line.productId > b.line.productId
            ? 1
            : 0,
      );
    for (const { line, index } of ordered) {
      const qty = new Prisma.Decimal(line.qty);
      const taken = await this.inventory.reserve(
        tx,
        line.productId,
        qty,
        session.warehouseId,
      );
      if (!taken) {
        const error = conflictError(
          `lines.${index}.qty`,
          t('errors.sales.insufficientStock', { args: { line: index + 1 } }),
        );
        Object.assign(error.extensions.details as object, {
          productId: line.productId.toString(),
        });
        throw error;
      }
      for (const held of taken)
        items.push({
          saleLineId: line.id,
          productId: line.productId,
          locationId: held.locationId,
          qty: held.qty,
        });
    }
    await this.inventory.issueReserved(
      tx,
      {
        saleId: order.id,
        orderNumber: order.orderNumber,
        userId: actor.userId,
      },
      items,
    );
  }

  private async openSession(id: bigint, tx?: Tx): Promise<PosSessionRow> {
    const session = await this.repo.posSession(id, tx);
    if (!session) throw validationError('posSessionId', 'INVALID');
    if (session.status !== 'OPEN')
      throw conflictError('posSessionId', t('errors.sales.sessionClosed'));
    return session;
  }
}

/** VAL-001 on payments, with the total and what the payments add up to. */
function mismatch(balance: ReturnType<typeof paymentBalance>) {
  return new GraphQLError(
    t('errors.sales.paymentMismatch', {
      args: {
        total: balance.total.toFixed(2),
        paid: balance.paid.toFixed(2),
      },
    }),
    {
      extensions: {
        code: 'VAL-001',
        details: {
          field: 'payments',
          reason: 'INVALID',
          totalUsd: balance.total.toFixed(2),
          paidUsd: balance.paid.toFixed(2),
          pendingUsd: balance.pending.toFixed(2),
        },
      },
    },
  );
}
