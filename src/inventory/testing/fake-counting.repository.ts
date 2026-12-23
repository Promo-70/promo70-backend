import type { Tx } from '../../common/transaction.js';
import type { StockInventoryCount } from '../../generated/prisma/client.js';
import {
  quantKey,
  type CountFilter,
  type CountingRepository,
  type CountLocation,
  type CountReview,
  type CountWithLines,
  type NewCount,
  type QuantQty,
} from '../counting.repository.js';
import type { FakeInventoryRepository } from './fake-inventory.repository.js';

/**
 * In-memory counts. Quantities are read from the FakeInventoryRepository's `quants` and `reserved`
 * (AVAILABLE condition), so an approved adjustment is seen by the next count.
 */
export class FakeCountingRepository implements CountingRepository {
  counts: CountWithLines[] = [];
  locations: CountLocation[] = [
    { id: 1n, warehouseId: 1n, locationType: 'INTERNAL', isActive: true },
    { id: 2n, warehouseId: 1n, locationType: 'DAMAGED', isActive: true },
  ];
  products = new Set<bigint>([100n, 101n]);
  lots = [{ id: 70n, productId: 100n }];
  costs = new Map<bigint, string>([
    [100n, '4.00'],
    [101n, '9.50'],
  ]);
  lineReasons = new Map<bigint, bigint>();
  private nextId = 1n;

  constructor(private readonly stock: FakeInventoryRepository) {}

  location(id: bigint) {
    return Promise.resolve(this.locations.find((l) => l.id === id) ?? null);
  }

  activeProducts(ids: bigint[]) {
    return Promise.resolve(new Set(ids.filter((id) => this.products.has(id))));
  }

  lotsOf(pairs: Array<{ productId: bigint; lotId: bigint }>) {
    return Promise.resolve(
      new Set(
        pairs
          .filter((p) =>
            this.lots.some(
              (l) => l.id === p.lotId && l.productId === p.productId,
            ),
          )
          .map((p) => p.lotId),
      ),
    );
  }

  findByPublicId(publicId: string) {
    const found = this.counts.find((c) => c.publicId === publicId);
    return Promise.resolve(found ? structuredClone(found) : null);
  }

  list(filter: CountFilter, skip: number, take: number) {
    return Promise.resolve(
      this.filtered(filter).slice(skip, skip + take) as StockInventoryCount[],
    );
  }

  count(filter: CountFilter) {
    return Promise.resolve(this.filtered(filter).length);
  }

  lock() {
    return Promise.resolve();
  }

  quants(
    _tx: Tx,
    locationId: bigint,
    items: Array<{ productId: bigint; lotId: bigint | null }>,
  ) {
    const result = new Map<string, QuantQty>();
    for (const item of items) {
      const key = `${item.productId}|${locationId}|${item.lotId ?? ''}|AVAILABLE`;
      const onHand = this.stock.quants.get(key);
      if (onHand != null)
        result.set(quantKey(item.productId, item.lotId), {
          onHand,
          reserved: this.stock.reserved.get(key) ?? '0',
        });
    }
    return Promise.resolve(result);
  }

  create(_tx: Tx, { lines, ...data }: NewCount) {
    const id = this.nextId++;
    const count: CountWithLines = {
      ...data,
      id,
      updatedAt: data.countedAt,
      lines: lines.map((l, i) => ({ ...l, id: id * 100n + BigInt(i) })),
    };
    this.counts.push(count);
    return Promise.resolve(structuredClone(count));
  }

  review(_tx: Tx, id: bigint, data: CountReview) {
    const count = this.counts.find((c) => c.id === id);
    if (count?.status !== 'PENDING_APPROVAL') return Promise.resolve(false);
    Object.assign(count, data, { updatedAt: data.reviewedAt });
    return Promise.resolve(true);
  }

  setLineReason(_tx: Tx, countId: bigint, reasonId: bigint) {
    this.lineReasons.set(countId, reasonId);
    return Promise.resolve();
  }

  productCosts(_tx: Tx, ids: bigint[]) {
    return Promise.resolve(
      new Map(ids.map((id) => [id, this.costs.get(id) ?? '0'])),
    );
  }

  snapshot() {
    return structuredClone({
      counts: this.counts,
      lineReasons: this.lineReasons,
    });
  }

  restore(state: ReturnType<FakeCountingRepository['snapshot']>) {
    this.counts = state.counts;
    this.lineReasons = state.lineReasons;
  }

  private filtered(filter: CountFilter) {
    return [...this.counts]
      .filter((c) => !filter.status || c.status === filter.status)
      .filter(
        (c) => filter.locationId == null || c.locationId === filter.locationId,
      )
      .reverse();
  }
}
