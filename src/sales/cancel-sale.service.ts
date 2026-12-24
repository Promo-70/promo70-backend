import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type Invoice, type Sale } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { InventoryService } from '../inventory/inventory.service.js';
import {
  CANCEL_SALE_REPOSITORY,
  type CancelSaleRepository,
} from './cancel-sale.repository.js';
import {
  annulmentInput,
  canAnnul,
  caracasDay,
  creditNoteLines,
  creditNoteNumber,
} from './sales.rules.js';

export interface CancelSaleInput {
  salePublicId?: string | null;
  reason?: string | null;
  /** UUIDv7 made by the client: the idempotency key of the credit note. */
  creditNotePublicId?: string | null;
}

export interface CancelSaleResult {
  sale: Sale;
  /** Null when nothing was collected or the sale has no receipt (FC) to credit. */
  creditNote: Invoice | null;
}

/** Warranty claims still being handled: the sale cannot be annulled under them (SC-02). */
const OPEN_CLAIMS = new Set(['UNDER_REVIEW', 'IN_CUSTODY', 'APPROVED']);

/**
 * Annulment of a confirmed sale (GC-10), by a supervisor (sales.order.cancel) with a reason. In one
 * transaction, or not at all: active reservations are released, the stock-out is reversed move by
 * move (an INCOMING_CANCELLATION picking), a credit note (NC) for what was collected is issued
 * against the receipt (FC) at the receipt's rate, the balance of a credit sale is written off, the
 * sale becomes CANCELLED and both are audited. The sale row is locked first: of two annulments at
 * once one does the work and the other gets the cancelled sale. The same creditNotePublicId
 * returns the same result.
 *
 * Warranty claims (SC-02): a sale with an open claim (UNDER_REVIEW, IN_CUSTODY, APPROVED) is not
 * annulled (CONFLICT). Units of claims resolved with a credit note are already back (in DAMAGED)
 * and credited, so they are not returned to AVAILABLE and the annulment NC leaves out what earlier
 * warranty NCs credited. Opening and resolving a claim lock the sale first too.
 */
@Injectable()
export class CancelSaleService {
  constructor(
    @Inject(CANCEL_SALE_REPOSITORY) private readonly repo: CancelSaleRepository,
    private readonly inventory: InventoryService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async cancel(
    input: CancelSaleInput,
    actor: AuditActor,
  ): Promise<CancelSaleResult> {
    if (!input.salePublicId?.trim())
      throw validationError('salePublicId', 'REQUIRED');
    const { reason, creditNotePublicId } = annulmentInput(input);
    const found = await this.repo.findByPublicId(input.salePublicId.trim());
    if (!found) throw notFoundError();

    return this.transactions.run(async (tx) => {
      await this.repo.lock(tx, found.id);
      const used = await this.repo.findInvoice(creditNotePublicId, tx);
      if (used && (used.saleId !== found.id || used.warrantyClaimId != null))
        throw conflictError(
          'creditNotePublicId',
          t('errors.sales.creditNoteInUse'),
        );
      const sale = (await this.repo.findById(tx, found.id))!;
      switch (canAnnul(sale)) {
        case 'ALREADY_CANCELLED':
          return {
            sale,
            creditNote: await this.repo.creditNote(sale.id, tx),
          };
        case 'NOT_CONFIRMED':
          throw conflictError(
            'salePublicId',
            t('errors.sales.notCancellable', { args: { status: sale.status } }),
          );
      }

      const claims = await this.repo.claims(tx, sale.id);
      if (claims.some((c) => OPEN_CLAIMS.has(c.status)))
        throw conflictError('salePublicId', t('errors.sales.openClaims'));
      // Units a credited claim took back (custody, then DAMAGED) do not return to AVAILABLE.
      const keep = new Map<bigint, Prisma.Decimal>();
      for (const c of claims)
        if (c.status === 'RESOLVED' && c.resolutionType === 'CREDIT_NOTE')
          keep.set(
            c.saleLineId,
            (keep.get(c.saleLineId) ?? new Prisma.Decimal(0)).plus(
              c.claimedQty,
            ),
          );

      const now = new Date();
      const released = await this.releaseReservations(tx, sale.id, now);
      const returned = await this.inventory.returnSale(
        tx,
        {
          saleId: sale.id,
          orderNumber: sale.orderNumber,
          userId: actor.userId,
        },
        keep,
      );
      const collected = await this.repo.collectedUsd(tx, sale.id);
      const warrantyCredited = await this.repo.warrantyCreditUsd(tx, sale.id);
      const creditNote = await this.issueCreditNote(
        tx,
        sale,
        collected,
        warrantyCredited,
        creditNotePublicId,
        now,
      );
      const writtenOff = sale.isCreditSale
        ? new Prisma.Decimal(sale.balanceDueUsd)
        : new Prisma.Decimal(0);
      if (writtenOff.gt(0))
        await this.repo.reduceCustomerBalance(
          tx,
          sale.customerId,
          writtenOff.toFixed(2),
        );
      if (
        !(await this.repo.annul(tx, sale.id, {
          cancelledBy: actor.userId,
          cancelReason: reason,
          cancelledAt: now,
        }))
      )
        throw conflictError(
          'salePublicId',
          t('errors.sales.notCancellable', { args: { status: sale.status } }),
        );

      await this.audit.record(
        actor,
        {
          action: 'CANCEL',
          entityName: 'Sale',
          entityPublicId: sale.publicId,
          oldValues: {
            status: sale.status,
            fulfillmentStatus: sale.fulfillmentStatus,
            balanceDueUsd: sale.balanceDueUsd.toString(),
          },
          newValues: {
            status: 'CANCELLED',
            fulfillmentStatus: 'CANCELLED',
            balanceDueUsd: '0',
            releasedReservations: released,
            returnedMoves: returned.length,
            collectedUsd: collected,
            warrantyCreditedUsd: warrantyCredited,
            keptByClaims: Object.fromEntries(
              [...keep].map(([line, qty]) => [line.toString(), qty.toFixed(3)]),
            ),
            creditNote: creditNote?.documentNumber ?? null,
            writtenOffUsd: writtenOff.toFixed(2),
          },
          reason,
        },
        tx,
      );
      if (creditNote)
        await this.audit.record(
          actor,
          {
            action: 'CREATE',
            entityName: 'Invoice',
            entityPublicId: creditNote.publicId,
            newValues: {
              type: 'NC',
              documentNumber: creditNote.documentNumber,
              sale: sale.publicId,
              totalUsd: creditNote.totalUsd.toString(),
              rate: creditNote.rate.toString(),
            },
            reason,
          },
          tx,
        );
      return { sale: (await this.repo.findById(tx, sale.id))!, creditNote };
    });
  }

  /** Active reservations to RELEASED (ORDER_CANCELLED) and their units free again. */
  private async releaseReservations(
    tx: Tx,
    saleId: bigint,
    now: Date,
  ): Promise<number> {
    const products: bigint[] = [];
    for (const r of await this.repo.activeReservations(tx, saleId)) {
      if (!(await this.repo.releaseReservation(tx, r.id, now))) continue;
      await this.inventory.release(tx, r.productId, {
        locationId: r.locationId,
        qty: new Prisma.Decimal(r.qty),
      });
      products.push(r.productId);
    }
    if (products.length) await this.inventory.refresh(tx, products);
    return products.length;
  }

  /**
   * NC for what was collected, against the receipt and at its rate (RN-13). When warranty NCs
   * already credited part of the receipt (SC-02), it credits at most what is left of the receipt
   * once those and the balance still due (written off apart) are taken out.
   */
  private async issueCreditNote(
    tx: Tx,
    sale: Sale,
    collectedUsd: string,
    warrantyCreditedUsd: string,
    publicId: string,
    now: Date,
  ): Promise<Invoice | null> {
    if (new Prisma.Decimal(collectedUsd).lte(0)) return null;
    const receipt = await this.repo.receipt(tx, sale.id);
    if (!receipt) return null;
    let amount = new Prisma.Decimal(collectedUsd);
    const credited = new Prisma.Decimal(warrantyCreditedUsd);
    if (credited.gt(0))
      amount = Prisma.Decimal.min(
        amount,
        Prisma.Decimal.max(
          new Prisma.Decimal(receipt.totalUsd)
            .minus(credited)
            .minus(sale.balanceDueUsd),
          0,
        ),
      );
    if (amount.lte(0)) return null;
    const { lines, totalUsd } = creditNoteLines(
      receipt.lines,
      receipt.totalUsd.toString(),
      amount.toFixed(2),
    );
    return this.repo.createCreditNote(tx, {
      publicId,
      documentNumber: creditNoteNumber(await this.repo.nextInvoiceSequence(tx)),
      parentId: receipt.id,
      saleId: sale.id,
      partnerId: receipt.partnerId,
      issueDate: caracasDay(now),
      rateId: receipt.rateId,
      rate: receipt.rate.toString(),
      totalUsd,
      totalVes: new Prisma.Decimal(totalUsd).mul(receipt.rate).toFixed(2),
      lines,
    });
  }

  /**
   * Partial credit note for an approved warranty claim (SC-02 RT-05 / RN-13), inside the caller's
   * transaction (which holds the sale lock). The NC hangs from the original FC (`parentId`) at its
   * `rateId` and `rate` (never today's rate) and credits the claimed quantity at the FC line of the
   * product: its subtotal per unit and its VAT per unit (when the FC has several lines of the product,
   * those at the sale line's price). Fails with CONFLICT when the sale is no longer CONFIRMED or
   * the FC or that line is missing; `details.field` is `claimPublicId`, the input of
   * resolveWarrantyClaim (the mutation that reaches it) that names the sale.
   * Balances mirror GC-10: only a credit sale lowers them, by min(NC total, balance due), on both
   * Sale.balanceDueUsd and Partner.currentBalanceUsd; a cash sale leaves them alone (what was paid
   * is refunded outside this flow). Idempotent by `creditNotePublicId`; audited.
   */
  async issueWarrantyCreditNoteInTx(
    tx: Tx,
    params: {
      saleId: bigint;
      salePublicId: string;
      warrantyClaimId: bigint;
      warrantyClaimPublicId: string;
      productId: bigint;
      claimedQty: Prisma.Decimal;
      /** SaleLine.unitPriceUsd of the claimed line, to pick among FC lines of the same product. */
      saleLineUnitPriceUsd: Prisma.Decimal;
      creditNotePublicId: string;
      reason: string;
      actor: AuditActor;
      now: Date;
    },
  ): Promise<Invoice> {
    const existing = await this.repo.findInvoice(params.creditNotePublicId, tx);
    if (existing) {
      if (existing.warrantyClaimId === params.warrantyClaimId) {
        return existing;
      }
      throw conflictError(
        'creditNotePublicId',
        t('errors.sales.creditNoteInUse'),
      );
    }

    const sale = await this.repo.findById(tx, params.saleId);
    if (!sale) throw notFoundError();
    if (sale.status !== 'CONFIRMED') {
      throw conflictError(
        'claimPublicId',
        t('errors.afterSales.saleNotClaimable'),
      );
    }
    const receipt = await this.repo.receipt(tx, params.saleId);
    if (!receipt) {
      throw conflictError(
        'claimPublicId',
        t('errors.afterSales.missingOriginalReceipt'),
      );
    }

    const ofProduct = receipt.lines.filter(
      (l) => l.productId === params.productId,
    );
    const atPrice = ofProduct.filter((l) =>
      new Prisma.Decimal(l.unitPriceUsd).equals(params.saleLineUnitPriceUsd),
    );
    const fcLines = atPrice.length ? atPrice : ofProduct;
    const sum = (pick: (l: (typeof fcLines)[number]) => string) =>
      fcLines.reduce(
        (total, l) => total.plus(pick(l)),
        new Prisma.Decimal(0),
      );
    const fcQty = sum((l) => l.qty);
    if (!fcLines.length || fcQty.lte(0)) {
      throw conflictError(
        'claimPublicId',
        t('errors.afterSales.missingReceiptLine'),
      );
    }
    const fcSubtotal = sum((l) => l.subtotalUsd);
    const fcTax = sum((l) => l.taxAmountUsd);
    const half = Prisma.Decimal.ROUND_HALF_UP;
    const subtotal = params.claimedQty
      .mul(fcSubtotal)
      .div(fcQty)
      .toDecimalPlaces(2, half);
    const taxAmount = params.claimedQty
      .mul(fcTax)
      .div(fcQty)
      .toDecimalPlaces(2, half);
    const unitPrice = fcSubtotal.div(fcQty).toDecimalPlaces(2, half);
    const total = subtotal.plus(taxAmount);
    const totalVes = total.mul(receipt.rate).toDecimalPlaces(2, half);

    const creditNote = await this.repo.createCreditNote(tx, {
      publicId: params.creditNotePublicId,
      documentNumber: creditNoteNumber(await this.repo.nextInvoiceSequence(tx)),
      parentId: receipt.id,
      saleId: params.saleId,
      warrantyClaimId: params.warrantyClaimId,
      partnerId: receipt.partnerId,
      issueDate: caracasDay(params.now),
      rateId: receipt.rateId,
      rate: receipt.rate.toString(),
      totalUsd: total.toFixed(2),
      totalVes: totalVes.toFixed(2),
      lines: [
        {
          productId: params.productId,
          qty: params.claimedQty.toFixed(3),
          unitPriceUsd: unitPrice.toFixed(2),
          subtotalUsd: subtotal.toFixed(2),
          taxAmountUsd: taxAmount.toFixed(2),
          totalUsd: total.toFixed(2),
        },
      ],
    });

    // Same rule as the annulment (GC-10): only what is still owed on a credit sale is written down.
    const balanceReduced = sale.isCreditSale
      ? Prisma.Decimal.min(
          total,
          Prisma.Decimal.max(new Prisma.Decimal(sale.balanceDueUsd), 0),
        )
      : new Prisma.Decimal(0);
    if (balanceReduced.gt(0)) {
      await this.repo.reduceSaleBalance(
        tx,
        sale.id,
        balanceReduced.toFixed(2),
      );
      await this.repo.reduceCustomerBalance(
        tx,
        sale.customerId,
        balanceReduced.toFixed(2),
      );
    }

    await this.audit.record(
      params.actor,
      {
        action: 'CREATE',
        entityName: 'Invoice',
        entityPublicId: creditNote.publicId,
        newValues: {
          type: 'NC',
          documentNumber: creditNote.documentNumber,
          sale: params.salePublicId,
          warrantyClaim: params.warrantyClaimPublicId,
          totalUsd: creditNote.totalUsd.toString(),
          totalVes: creditNote.totalVes.toString(),
          rate: creditNote.rate.toString(),
          balanceReducedUsd: balanceReduced.toFixed(2),
        },
        reason: params.reason,
      },
      tx,
    );

    return creditNote;
  }
}
