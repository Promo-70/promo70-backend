import { Injectable } from '@nestjs/common';
import type { Tx } from '../../common/transaction.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CountingService } from '../../inventory/counting.service.js';
import { parseInventoryCountPayload } from '../sync.rules.js';
import { SyncOperationType } from '../sync.types.js';
import type {
  SyncHandler,
  SyncOperationContext,
} from './sync-handler.interface.js';

/**
 * Offline INVENTORY_COUNT handler (PL-01 RT-05):
 * - Conflict if the referenced StockInventoryCount is already APPROVED, or if the stock quant /
 *   product quantity changed after the device's baseline snapshot (`baselineQty` / `baselineAt`).
 * - Apply records the count through CountingService (SE-08), with the operation's publicId: no
 *   difference is approved at once, a difference waits for a supervisor's approval.
 */
@Injectable()
export class InventoryCountSyncHandler implements SyncHandler {
  constructor(private readonly counting: CountingService) {}

  readonly type = SyncOperationType.INVENTORY_COUNT;
  /** Same as Mutation.submitInventoryCount (SE-08). */
  readonly permission = 'inventory.count.create';

  validatePayload(payload: unknown): void {
    parseInventoryCountPayload(payload);
  }

  async detectConflict(
    op: SyncOperationContext,
    tx: Tx,
  ): Promise<string | null> {
    const parsed = parseInventoryCountPayload(op.payload);

    if (parsed.inventoryCountId !== undefined) {
      const count = await tx.stockInventoryCount.findUnique({
        where: { id: parsed.inventoryCountId },
        select: { status: true },
      });
      if (!count) return 'INVENTORY_COUNT_NOT_FOUND';
      if (count.status === 'APPROVED')
        return 'INVENTORY_COUNT_ALREADY_APPROVED';
    }

    const quants = await tx.stockQuant.findMany({
      where: {
        productId: parsed.productId,
        locationId: parsed.locationId,
        condition: 'AVAILABLE',
      },
      select: { qtyOnHand: true, updatedAt: true },
    });

    if (quants.length > 0) {
      let currentQty = new Prisma.Decimal(0);
      let latestUpdatedAt = new Date(0);
      for (const q of quants) {
        currentQty = currentQty.plus(q.qtyOnHand);
        if (q.updatedAt > latestUpdatedAt) latestUpdatedAt = q.updatedAt;
      }
      if (
        !currentQty.eq(parsed.baselineQty) ||
        latestUpdatedAt > parsed.baselineAt
      ) {
        return 'STOCK_CHANGED_SINCE_BASELINE';
      }
      return null;
    }

    const product = await tx.product.findUnique({
      where: { id: parsed.productId },
      select: { qtyAvailable: true, updatedAt: true },
    });
    if (!product) return 'PRODUCT_NOT_FOUND';
    if (
      !new Prisma.Decimal(product.qtyAvailable).eq(parsed.baselineQty) ||
      product.updatedAt > parsed.baselineAt
    ) {
      return 'STOCK_CHANGED_SINCE_BASELINE';
    }
    return null;
  }

  async apply(
    op: SyncOperationContext,
    tx: Tx,
  ): Promise<'APPLIED' | 'PENDING'> {
    const parsed = parseInventoryCountPayload(op.payload);
    await this.counting.submitIn(
      tx,
      {
        publicId: op.publicId,
        locationId: parsed.locationId,
        lines: [
          {
            productId: parsed.productId,
            lotId: null,
            countedQty: parsed.countedQty.toFixed(3),
          },
        ],
      },
      op.actor,
    );
    return 'APPLIED';
  }
}
