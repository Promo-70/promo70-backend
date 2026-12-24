import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type Payment } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { RateService } from '../pricing/rate.service.js';
import {
  PAYMENT_NOTIFIER,
  type PaymentNotifier,
} from './payment-notifier.js';
import {
  PAYMENTS_REPOSITORY,
  type PaymentsRepository,
} from './payments.repository.js';
import {
  configuredReceiptHosts,
  isAllowedReceiptUrl,
  isOverdue,
  isReportable,
  parseOptionalReceiptUrl,
  parsePaymentAmount,
  parsePaymentDate,
  parsePaymentDescription,
  parsePaymentReference,
  parseUuid,
  requiresReference,
  usdEquivalent,
} from './payments.rules.js';
import type {
  CreditOrder,
  PaymentsFilterInput,
  ReportCreditPaymentInput,
} from './payments.types.js';

export interface PaymentCaller {
  actor: AuditActor;
  partnerId: bigint | null;
}

/**
 * Customer credit account view and reported payments (AF-02).
 * Reporting a payment creates a REPORTED Payment plus a provisional PaymentPartial that links it to
 * the order it was reported for (amount_applied_usd = its USD equivalent), so AF-03 verification
 * applies it to that order. Neither reduces Sale.balanceDueUsd nor Partner.currentBalanceUsd: only
 * verification does; a rejected payment's provisional partial applies nothing.
 */
@Injectable()
export class PaymentsService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  private readonly logger = new Logger(PaymentsService.name);
  private readonly receiptHosts: ReadonlySet<string>;

  constructor(
    @Inject(PAYMENTS_REPOSITORY) private readonly repo: PaymentsRepository,
    private readonly rates: RateService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Inject(PAYMENT_NOTIFIER) private readonly notifier: PaymentNotifier,
    config: ConfigService,
  ) {
    this.receiptHosts = configuredReceiptHosts({
      RECEIPT_IMAGE_HOSTS: config.get<string>('RECEIPT_IMAGE_HOSTS'),
      STORAGE_PUBLIC_ENDPOINT: config.get<string>('STORAGE_PUBLIC_ENDPOINT'),
      STORAGE_ENDPOINT: config.get<string>('STORAGE_ENDPOINT'),
    });
  }

  /** Returns paginated confirmed credit orders of the authenticated customer (RF-01). */
  async myCreditAccount(
    caller: PaymentCaller,
    skip?: number | null,
    take?: number | null,
  ): Promise<CreditOrder[]> {
    if (caller.partnerId == null) return [];
    const p = page(skip, take);
    const sales = await this.repo.listCreditOrders(
      caller.partnerId,
      p.skip,
      p.take,
    );
    const now = this.now();

    return sales.map((s) => {
      const total = new Prisma.Decimal(s.totalUsd);
      const balance = new Prisma.Decimal(s.balanceDueUsd);
      const verifiedPaid = Prisma.Decimal.max(
        total.minus(balance),
        new Prisma.Decimal(0),
      );
      return {
        publicId: s.publicId,
        orderNumber: s.orderNumber,
        totalUsd: total.toFixed(2),
        verifiedPaidUsd: verifiedPaid.toFixed(2),
        balanceDueUsd: balance.toFixed(2),
        dueDate: s.dueDate,
        isOverdue: isOverdue(s.dueDate, balance, now),
        confirmedAt: s.confirmedAt,
      };
    });
  }

  /**
   * Reports a customer payment against one of their own confirmed credit orders (RF-02..RF-05).
   * Idempotent by client `publicId` (UUIDv7); leaves balances untouched until verified by AF-03.
   */
  async reportCreditPayment(
    input: ReportCreditPaymentInput,
    caller: PaymentCaller,
  ): Promise<Payment> {
    if (caller.partnerId == null) {
      throw new GraphQLError(t('errors.sales.noPartner'), {
        extensions: { code: 'FAILED_PRECONDITION' },
      });
    }

    const publicId = parseUuid(input.publicId, 'publicId');
    const salePublicId = parseUuid(input.salePublicId, 'salePublicId');
    const methodCode =
      typeof input.paymentMethodCode === 'string'
        ? input.paymentMethodCode.trim().toUpperCase()
        : '';
    if (!methodCode) throw validationError('paymentMethodCode', 'REQUIRED');

    const method = await this.repo.findPaymentMethodByCode(methodCode);
    if (!method || !method.isActive) {
      throw validationError('paymentMethodCode', 'INVALID');
    }

    const amountOriginal = parsePaymentAmount(input.amountOriginal);
    const referenceNumber = parsePaymentReference(
      input.referenceNumber,
      requiresReference(method),
    );
    const description = parsePaymentDescription(input.description);
    const paymentDate = parsePaymentDate(input.paymentDate, this.now());
    const receiptImageUrl = parseOptionalReceiptUrl(input.receiptImageUrl);
    // Only receipts on the storage hosts can be stored: the same hosts extractReceipt reads (AF-04).
    if (
      receiptImageUrl &&
      !isAllowedReceiptUrl(receiptImageUrl, this.receiptHosts)
    ) {
      throw validationError('receiptImageUrl', 'INVALID');
    }

    const sale = await this.repo.findSaleByPublicId(salePublicId);
    // Someone else's order answers NOT_FOUND, like an order that does not exist (AF-02 RF-04b).
    if (!sale || sale.customerId !== caller.partnerId) throw notFoundError();
    if (!isReportable(sale)) {
      throw conflictError('salePublicId', t('errors.payments.saleNotPayable'));
    }

    const rate = await this.rateFor(paymentDate, method.inBaseCurrency);
    const rateValue = new Prisma.Decimal(rate.rateValue.toString());
    const amountUsd = usdEquivalent(
      amountOriginal,
      method.inBaseCurrency,
      rateValue,
    );

    let createdNew = false;
    let duplicateRefWarning = false;

    const payment = await this.transactions.run((tx) =>
      idempotent(publicId, {
        find: () => this.repo.findPaymentWithSales(publicId, tx),
        same: (existing) =>
          existing.partnerId === caller.partnerId &&
          existing.saleIds.includes(sale.id) &&
          existing.paymentMethodId === method.id &&
          new Prisma.Decimal(existing.amountOriginal.toString()).equals(
            amountOriginal,
          ) &&
          existing.paymentDate.getTime() === paymentDate.getTime() &&
          (existing.referenceNumber ?? null) === referenceNumber &&
          (existing.description ?? null) === description,
        create: async () => {
          // The order is locked so two reports cannot both take the last part of the balance.
          await this.repo.lockSale(tx, sale.id);
          const locked = (await this.repo.findSaleById(sale.id, tx))!;
          if (!isReportable(locked)) {
            throw conflictError(
              'salePublicId',
              t('errors.payments.saleNotPayable'),
            );
          }
          const pending = await this.repo.reportedPendingUsd(tx, sale.id);
          if (
            amountUsd.gt(
              new Prisma.Decimal(locked.balanceDueUsd).minus(pending),
            )
          ) {
            throw conflictError(
              'amountOriginal',
              t('errors.payments.amountExceedsBalance'),
            );
          }

          createdNew = true;
          duplicateRefWarning = referenceNumber
            ? await this.repo.hasDuplicateReference(
                method.id,
                referenceNumber,
                tx,
              )
            : false;

          const created = await this.repo.createReportedPayment(tx, {
            publicId,
            partnerId: sale.customerId,
            paymentMethodId: method.id,
            currencyId: method.currencyId,
            rateId: rate.id,
            exchangeRateVes: rateValue.toFixed(6),
            amountOriginal: amountOriginal.toFixed(2),
            amountUsdEquivalent: amountUsd.toFixed(2),
            referenceNumber,
            description,
            receiptImageUrl,
            paymentDate,
            reportedBy: caller.actor.userId,
            saleId: sale.id,
            amountAppliedUsd: amountUsd.toFixed(2),
          });

          await this.audit.record(
            caller.actor,
            {
              action: 'CREATE',
              entityName: 'Payment',
              entityPublicId: created.publicId,
              newValues: {
                salePublicId: sale.publicId,
                paymentMethodCode: method.code,
                status: created.status,
                amountOriginal: amountOriginal.toFixed(2),
                amountUsdEquivalent: amountUsd.toFixed(2),
                exchangeRateVes: rateValue.toFixed(6),
                paymentDate: paymentDate.toISOString(),
                referenceNumber,
                description,
                duplicateReferenceWarning: duplicateRefWarning,
              },
            },
            tx,
          );

          return { ...created, saleIds: [sale.id] };
        },
      }),
    );

    if (createdNew) {
      try {
        await this.notifier.paymentReported({
          paymentPublicId: payment.publicId,
          salePublicId: sale.publicId,
          amountUsdEquivalent: amountUsd.toFixed(2),
          duplicateReferenceWarning: duplicateRefWarning,
        });
      } catch (err) {
        this.logger.warn(
          `Payment notification failed for ${payment.publicId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return payment;
  }

  /**
   * Rate stored with the report. A VES payment needs the official rate in force at its date (RF-04);
   * a USD payment does not depend on any rate (AF-03 RF-02): Payment.rateId is NOT NULL, so it keeps
   * the rate in force at that date or, when none was registered yet, the newest one, only as a
   * reference. Without any rate at all the report cannot be stored.
   */
  private async rateFor(paymentDate: Date, inBaseCurrency: boolean) {
    const rate =
      (await this.rates.at(paymentDate)) ??
      (inBaseCurrency ? ((await this.rates.list(0, 1))[0] ?? null) : null);
    if (!rate) {
      throw new GraphQLError(t('errors.sales.noRate'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
      });
    }
    return rate;
  }

  /** Returns the authenticated customer's own payments, newest first (RF-06). */
  myPayments(
    caller: PaymentCaller,
    skip?: number | null,
    take?: number | null,
  ): Promise<Payment[]> {
    if (caller.partnerId == null) return Promise.resolve([]);
    const p = page(skip, take);
    return this.repo.listPayments(
      { partnerId: caller.partnerId },
      p.skip,
      p.take,
    );
  }

  /** Staff listing of payments (requires payments.payment.read). */
  listPayments(
    filter: PaymentsFilterInput | null | undefined,
    skip?: number | null,
    take?: number | null,
  ): Promise<Payment[]> {
    const p = page(skip, take);
    return this.repo.listPayments(
      {
        status: filter?.status ?? null,
        partnerId: filter?.partnerId ?? null,
      },
      p.skip,
      p.take,
    );
  }
}
