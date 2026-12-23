import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { Tx } from '../../common/transaction.js';
import { ReceivingService } from '../../inventory/receiving.service.js';
import { parseReceiptPayload } from '../sync.rules.js';
import { SyncOperationType } from '../sync.types.js';
import type {
  SyncHandler,
  SyncOperationContext,
} from './sync-handler.interface.js';

const RECEIVABLE_STATUSES = new Set(['APPROVED', 'PARTIALLY_RECEIVED']);

/**
 * Offline RECEIPT handler (PL-01 RT-05):
 * - Conflict if purchase does not exist, is cancelled/not receivable, a line is already fully
 *   received, or requested qty exceeds pending qty.
 * - Apply delegates to ReceivingService.receivePurchaseInTx (SE-07) in the same transaction.
 */
@Injectable()
export class ReceiptSyncHandler implements SyncHandler {
  readonly type = SyncOperationType.RECEIPT;
  /** Same as Mutation.receivePurchase (src/rbac/rules.ts). */
  readonly permission = 'inventory.receipt.create';

  constructor(private readonly receiving: ReceivingService) {}

  validatePayload(payload: unknown): void {
    parseReceiptPayload(payload);
  }

  async detectConflict(
    op: SyncOperationContext,
    tx: Tx,
  ): Promise<string | null> {
    const parsed = parseReceiptPayload(op.payload);
    const purchase = await tx.purchase.findUnique({
      where: { publicId: parsed.purchaseId },
      select: {
        id: true,
        status: true,
        purchaseLines: {
          select: {
            productId: true,
            orderedQty: true,
            receivedQty: true,
          },
        },
      },
    });

    if (!purchase) return 'PURCHASE_NOT_FOUND';
    if (!RECEIVABLE_STATUSES.has(purchase.status)) {
      return `PURCHASE_STATUS_${purchase.status}`;
    }

    const byProduct = new Map(
      purchase.purchaseLines.map((l) => [l.productId, l]),
    );
    const totals = new Map<bigint, Prisma.Decimal>();
    for (const line of parsed.lines) {
      const prev = totals.get(line.productId) ?? new Prisma.Decimal(0);
      totals.set(line.productId, prev.plus(line.qty));
    }

    for (const [productId, qty] of totals) {
      const pLine = byProduct.get(productId);
      if (!pLine) return `PRODUCT_NOT_IN_PURCHASE:${productId}`;
      const pending = new Prisma.Decimal(pLine.orderedQty).minus(
        pLine.receivedQty,
      );
      if (pending.lte(0)) return `LINE_ALREADY_RECEIVED:${productId}`;
      if (qty.gt(pending)) return `QTY_EXCEEDS_PENDING:${productId}`;
    }

    return null;
  }

  async apply(
    op: SyncOperationContext,
    tx: Tx,
  ): Promise<'APPLIED' | 'PENDING'> {
    const parsed = parseReceiptPayload(op.payload);
    await this.receiving.receivePurchaseInTx(
      tx,
      {
        publicId: op.publicId,
        purchaseId: parsed.purchaseId,
        destLocationId: parsed.destLocationId,
        lines: parsed.lines.map((l) => ({
          productId: l.productId,
          doneQty: l.qty,
          destLocationId: l.destLocationId,
          lotId: l.lotId,
        })),
      },
      op.actor,
    );
    return 'APPLIED';
  }
}
