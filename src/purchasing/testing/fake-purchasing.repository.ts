import { Prisma, type Purchase } from '../../generated/prisma/client.js';
import type { Tx } from '../../common/transaction.js';
import type {
  HistoryRow,
  NewPurchase,
  PurchaseFilter,
  PurchasingRepository,
  RuleRow,
  SupplierRow,
} from '../purchasing.repository.js';

/** In-memory repository to test PurchasingService without a database. */
export class FakePurchasingRepository implements PurchasingRepository {
  rules: RuleRow[] = [];
  suppliers: SupplierRow[] = [
    { id: 10n, partnerType: 'SUPPLIER', isActive: true },
  ];
  activeProducts = new Set<bigint>([1n, 2n]);
  currencies = [
    { id: 1n, code: 'USD' },
    { id: 2n, code: 'VES' },
  ];
  purchases: Array<
    Purchase & { lineCount: number; lines: NewPurchase['lines'] }
  > = [];
  sequence = 0n;

  findRules(warehouseId: bigint | null) {
    return Promise.resolve(
      this.rules.filter(
        (r) => warehouseId == null || r.warehouseId === warehouseId,
      ),
    );
  }

  findSupplier(id: bigint) {
    return Promise.resolve(this.suppliers.find((s) => s.id === id) ?? null);
  }

  findActiveProductIds(ids: bigint[]) {
    return Promise.resolve(ids.filter((id) => this.activeProducts.has(id)));
  }

  findCurrency(id: bigint) {
    return Promise.resolve(this.currencies.find((c) => c.id === id) ?? null);
  }

  findByPublicId(publicId: string) {
    const found = this.purchases.find((p) => p.publicId === publicId);
    return Promise.resolve(found ? { ...found } : null);
  }

  list(filter: PurchaseFilter, skip: number, take: number) {
    return Promise.resolve(
      this.purchases
        .filter(
          (p) =>
            (!filter.status || p.status === filter.status) &&
            (!filter.supplierId || p.supplierId === filter.supplierId),
        )
        .slice(skip, skip + take),
    );
  }

  nextOrderSequence(_tx: Tx) {
    return Promise.resolve(++this.sequence);
  }

  create(_tx: Tx, data: NewPurchase) {
    const { lines, ...rest } = data;
    const purchase = {
      ...rest,
      id: BigInt(this.purchases.length + 1),
      publicId: data.publicId ?? `po-${this.purchases.length + 1}`,
      status: 'PENDING_APPROVAL',
      exchangeRateValue: new Prisma.Decimal(data.exchangeRateValue),
      subtotalUsd: new Prisma.Decimal(data.subtotalUsd),
      taxTotalUsd: new Prisma.Decimal(0),
      totalUsd: new Prisma.Decimal(data.totalUsd),
      reviewedBy: null,
      reviewReason: null,
      reviewedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      lineCount: lines.length,
      lines,
    } as Purchase & { lineCount: number; lines: NewPurchase['lines'] };
    this.purchases.push(purchase);
    return Promise.resolve(purchase);
  }

  updateSupplierTerms(_tx: Tx, id: bigint, data: object) {
    return Promise.resolve({
      before: { id },
      after: { id, ...data },
      publicId: `partner-${id}`,
    });
  }

  listSuppliers(skip: number, take: number) {
    return Promise.resolve(this.suppliers.slice(skip, skip + take));
  }

  /** Audit entries returned by history(), set by the test. */
  auditRows: HistoryRow[] = [];

  decide(
    _tx: Tx,
    id: bigint,
    decision: {
      status: 'APPROVED' | 'REJECTED';
      reviewedBy: bigint;
      reviewReason: string | null;
    },
  ) {
    const purchase = this.purchases.find((p) => p.id === id);
    if (!purchase || purchase.status !== 'PENDING_APPROVAL')
      return Promise.resolve(null);
    Object.assign(purchase, decision, {
      reviewedAt: new Date(),
      updatedAt: new Date(),
    });
    return Promise.resolve({ ...purchase });
  }

  history(_publicId: string) {
    return Promise.resolve(this.auditRows);
  }
}
