import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import type { Tx } from './transaction.js';

export interface StockOut {
  quantId: bigint;
  /** Used to lock in a fixed order: by product, then by quant. */
  productId: bigint;
  qty: Prisma.Decimal | string | number;
  /** Also release this much of the quant's reservation (a sale taking what it reserved). */
  fromReservation?: boolean;
}

/**
 * Takes stock out of quants inside a transaction. Each quant is updated by one statement that
 * carries the condition (`qty_on_hand - qty_reserved >= qty`, or `qty_reserved >= qty` when it
 * consumes a reservation), so two concurrent sales never read, compute and write apart and cannot
 * leave negative stock. Rows are touched by ascending productId so sales sharing products do not deadlock.
 *
 * Fails with INSUFFICIENT_STOCK (and the whole transaction rolls back) when a quant lacks the quantity.
 */
export async function takeStock(tx: Tx, lines: StockOut[]): Promise<void> {
  const ordered = [...lines].sort(
    (a, b) => cmp(a.productId, b.productId) || cmp(a.quantId, b.quantId),
  );
  for (const line of ordered) {
    const qty = new Prisma.Decimal(line.qty);
    if (!qty.isFinite() || qty.lte(0))
      throw new Error('takeStock: qty must be > 0');
    const updated = line.fromReservation
      ? await tx.$executeRaw`
          UPDATE "StockQuant"
          SET qty_on_hand = qty_on_hand - ${qty}, qty_reserved = qty_reserved - ${qty}, updated_at = now()
          WHERE id = ${line.quantId} AND qty_reserved >= ${qty} AND qty_on_hand >= ${qty}`
      : await tx.$executeRaw`
          UPDATE "StockQuant"
          SET qty_on_hand = qty_on_hand - ${qty}, updated_at = now()
          WHERE id = ${line.quantId} AND qty_on_hand - qty_reserved >= ${qty}`;
    if (updated === 0) {
      throw new GraphQLError(t('errors.stock.insufficient'), {
        extensions: {
          code: 'INSUFFICIENT_STOCK',
          details: { productId: line.productId.toString() },
        },
      });
    }
  }
}

function cmp(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
