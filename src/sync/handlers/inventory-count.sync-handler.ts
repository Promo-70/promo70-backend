import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { Tx } from '../../common/transaction.js';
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
 * - Apply returns PENDING while SE-08 (inventory count approval service) is not yet implemented.
 */
@Injectable()
export class InventoryCountSyncHandler implements SyncHandler {
  readonly type = SyncOperationType.INVENTORY_COUNT;
  /** Same as Mutation.createStockInventoryCount until SE-08 defines its own mutation. */
  readonly permission = 'inventory.stockInventoryCount.create';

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
      },
      select: { quantity: true, updatedAt: true },
    });

    if (quants.length > 0) {
      let currentQty = new Prisma.Decimal(0);
      let latestUpdatedAt = new Date(0);
      for (const q of quants) {
        currentQty = currentQty.plus(q.quantity);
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

  async apply(): Promise<'APPLIED' | 'PENDING'> {
    // SE-08 (InventoryCountService) is not yet implemented; keep queued as PENDING per PL-01.
    return 'PENDING';
  }
}
