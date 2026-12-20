import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../common/transaction.js';
import type { ItemCondition, Prisma } from '../generated/prisma/client.js';
import {
  INVENTORY_REPOSITORY,
  type InventoryRepository,
} from './inventory.repository.js';

export interface StockEntry {
  productId: bigint;
  locationId: bigint;
  lotId: bigint | null;
  condition: ItemCondition;
  qty: Prisma.Decimal;
}

/**
 * The only place that changes stock (SE-07). It runs inside the caller's transaction: quants and the
 * Product totals change together with the document that moved them, or not at all.
 */
@Injectable()
export class InventoryService {
  constructor(
    @Inject(INVENTORY_REPOSITORY) private readonly repo: InventoryRepository,
  ) {}

  /** Adds units to stock and recalculates the totals of the products touched. */
  async receive(tx: Tx, entries: StockEntry[]): Promise<void> {
    // A fixed order of quant locks, so two receipts of the same products cannot deadlock.
    const sorted = [...entries].sort((a, b) => key(a).localeCompare(key(b)));
    for (const entry of sorted) {
      await this.repo.addToQuant(tx, { ...entry, qty: entry.qty.toFixed(3) });
    }
    await this.repo.recalcProducts(tx, [
      ...new Set(entries.map((e) => e.productId)),
    ]);
  }
}

function key(e: StockEntry): string {
  return `${e.productId.toString().padStart(20, '0')}|${e.locationId.toString().padStart(20, '0')}|${e.lotId ?? ''}|${e.condition}`;
}
