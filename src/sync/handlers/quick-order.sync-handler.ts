import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { Tx } from '../../common/transaction.js';
import { parseQuickOrderPayload } from '../sync.rules.js';
import { SyncOperationType } from '../sync.types.js';
import type {
  SyncHandler,
  SyncOperationContext,
} from './sync-handler.interface.js';

/**
 * Offline QUICK_ORDER handler (PL-01 RT-05):
 * - Conflict if any product is missing/inactive, its list price (`priceUsd`) changed relative to
 *   `expectedPriceUsd`, or available stock (`qtyAvailable`) is lower than requested `qty`.
 * - Apply returns PENDING while the GC quick-order service is not yet implemented.
 */
@Injectable()
export class QuickOrderSyncHandler implements SyncHandler {
  readonly type = SyncOperationType.QUICK_ORDER;
  /** Same as Mutation.createCounterOrder (GC-03). */
  readonly permission = 'sales.order.create';

  validatePayload(payload: unknown): void {
    parseQuickOrderPayload(payload);
  }

  async detectConflict(
    op: SyncOperationContext,
    tx: Tx,
  ): Promise<string | null> {
    const parsed = parseQuickOrderPayload(op.payload);
    const productIds = [...new Set(parsed.lines.map((l) => l.productId))];
    const products = await tx.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, isActive: true, priceUsd: true, qtyAvailable: true },
    });
    const byId = new Map(products.map((p) => [p.id, p]));

    for (const line of parsed.lines) {
      const product = byId.get(line.productId);
      if (!product || !product.isActive) {
        return `PRODUCT_UNAVAILABLE:${line.productId}`;
      }
      if (!new Prisma.Decimal(product.priceUsd).eq(line.expectedPriceUsd)) {
        return `PRICE_CHANGED:${line.productId}`;
      }
      if (new Prisma.Decimal(product.qtyAvailable).lt(line.qty)) {
        return `INSUFFICIENT_STOCK:${line.productId}`;
      }
    }

    return null;
  }

  async apply(): Promise<'APPLIED' | 'PENDING'> {
    // GC quick-order service is not yet implemented; keep queued as PENDING per PL-01.
    return 'PENDING';
  }
}
