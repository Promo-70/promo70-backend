import type { Tx } from '../common/transaction.js';
import type { Purchase, PurchaseStatus } from '../generated/prisma/client.js';

export const PURCHASING_REPOSITORY = Symbol('PURCHASING_REPOSITORY');

/** An active reposition rule with its stock figures. */
export interface RuleRow {
  ruleId: bigint;
  productId: bigint;
  productPublicId: string;
  productName: string;
  internalSku: string;
  warehouseId: bigint;
  preferredSupplierId: bigint | null;
  minQty: string;
  maxQty: string;
  rotationIndex: string | null;
  available: string;
  pending: string;
}

export interface SupplierRow {
  id: bigint;
  partnerType: string;
  isActive: boolean;
}

export interface NewPurchase {
  publicId?: string;
  orderNumber: string;
  supplierId: bigint;
  currencyId: bigint;
  rateId: bigint | null;
  exchangeRateValue: string;
  justification: string | null;
  subtotalUsd: string;
  totalUsd: string;
  createdBy: bigint;
  lines: Array<{
    productId: bigint;
    orderedQty: string;
    unitCostUsd: string;
    subtotalUsd: string;
  }>;
}

export interface HistoryRow {
  action: string;
  userId: bigint | null;
  username: string | null;
  reason: string | null;
  oldValues: unknown;
  newValues: unknown;
  createdAt: Date;
}

export interface PurchaseFilter {
  status?: PurchaseStatus | null;
  supplierId?: bigint | null;
}

/** Reads and writes purchasing data. Never touches stock. */
export interface PurchasingRepository {
  /** Active rules of active products (optionally of one warehouse), with available and pending quantities. */
  findRules(warehouseId: bigint | null): Promise<RuleRow[]>;
  findSupplier(id: bigint): Promise<SupplierRow | null>;
  /** Ids of the products that exist and are active, among the given ones. */
  findActiveProductIds(ids: bigint[]): Promise<bigint[]>;
  findCurrency(id: bigint): Promise<{ id: bigint; code: string } | null>;
  /** With `tx`, reads inside that transaction (idempotent retries). */
  findByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<(Purchase & { lineCount: number }) | null>;
  list(filter: PurchaseFilter, skip: number, take: number): Promise<Purchase[]>;
  nextOrderSequence(tx: Tx): Promise<bigint>;
  /**
   * Sets the decision only if the order is still PENDING_APPROVAL (conditional update); returns the
   * updated order, or null when another reviewer decided first.
   */
  decide(
    tx: Tx,
    id: bigint,
    decision: {
      status: 'APPROVED' | 'REJECTED';
      reviewedBy: bigint;
      reviewReason: string | null;
    },
  ): Promise<Purchase | null>;
  /** Audit entries of an order, oldest first. */
  history(publicId: string): Promise<HistoryRow[]>;
  updateSupplierTerms(
    tx: Tx,
    id: bigint,
    data: {
      supplierLeadTimeDays?: number | null;
      supplierConditions?: string | null;
    },
  ): Promise<{ before: object; after: object; publicId: string }>;
  listSuppliers(skip: number, take: number): Promise<object[]>;
  create(tx: Tx, data: NewPurchase): Promise<Purchase>;
}
