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

/**
 * Annulment of a confirmed sale (GC-10), by a supervisor (sales.order.cancel) with a reason. In one
 * transaction, or not at all: active reservations are released, the stock-out is reversed move by
 * move (an INCOMING_CANCELLATION picking), a credit note (NC) for what was collected is issued
 * against the receipt (FC) at the receipt's rate, the balance of a credit sale is written off, the
 * sale becomes CANCELLED and both are audited. The sale row is locked first: of two annulments at
 * once one does the work and the other gets the cancelled sale. The same creditNotePublicId
 * returns the same result.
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
      if (used && used.saleId !== found.id)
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

      const now = new Date();
      const released = await this.releaseReservations(tx, sale.id, now);
      const returned = await this.inventory.returnSale(tx, {
        saleId: sale.id,
        orderNumber: sale.orderNumber,
        userId: actor.userId,
      });
      const collected = await this.repo.collectedUsd(tx, sale.id);
      const creditNote = await this.issueCreditNote(
        tx,
        sale,
        collected,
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

  /** NC for what was collected, against the receipt and at its rate (RN-13). */
  private async issueCreditNote(
    tx: Tx,
    sale: Sale,
    collectedUsd: string,
    publicId: string,
    now: Date,
  ): Promise<Invoice | null> {
    if (new Prisma.Decimal(collectedUsd).lte(0)) return null;
    const receipt = await this.repo.receipt(tx, sale.id);
    if (!receipt) return null;
    const { lines, totalUsd } = creditNoteLines(
      receipt.lines,
      receipt.totalUsd.toString(),
      collectedUsd,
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
}
