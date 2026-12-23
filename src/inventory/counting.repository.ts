import type { Tx } from '../common/transaction.js';
import type {
  InventoryCountStatus,
  StockInventoryCount,
  StockLocationType,
} from '../generated/prisma/client.js';

export const COUNTING_REPOSITORY = Symbol('COUNTING_REPOSITORY');

export interface CountLineRow {
  id: bigint;
  productId: bigint;
  lotId: bigint | null;
  systemQty: string;
  countedQty: string;
  differenceQty: string;
}

export type CountWithLines = StockInventoryCount & { lines: CountLineRow[] };

export interface CountLocation {
  id: bigint;
  warehouseId: bigint;
  locationType: StockLocationType;
  isActive: boolean;
}

/** What a quant (product, location, lot, AVAILABLE) holds now. */
export interface QuantQty {
  onHand: string;
  reserved: string;
}

export interface NewCount {
  publicId: string;
  warehouseId: bigint;
  locationId: bigint;
  status: 'APPROVED' | 'PENDING_APPROVAL';
  countedBy: bigint;
  countedAt: Date;
  /** Set when the count has no difference: approved as it is recorded. */
  reviewedBy: bigint | null;
  reviewedAt: Date | null;
  investigationCause: string | null;
  lines: Array<{
    productId: bigint;
    lotId: bigint | null;
    systemQty: string;
    countedQty: string;
    differenceQty: string;
  }>;
}

export interface CountReview {
  status: 'APPROVED' | 'REJECTED';
  reviewedBy: bigint;
  reviewedAt: Date;
  investigationCause: string;
}

export interface CountFilter {
  status?: InventoryCountStatus | null;
  locationId?: bigint | null;
}

/** Physical counts and their review (SE-08). Stock itself changes only through InventoryService. */
export interface CountingRepository {
  location(id: bigint): Promise<CountLocation | null>;
  /** Ids among `ids` of active products. */
  activeProducts(ids: bigint[]): Promise<Set<bigint>>;
  /** Ids among `ids` of lots of the given product. */
  lotsOf(
    pairs: Array<{ productId: bigint; lotId: bigint }>,
  ): Promise<Set<bigint>>;
  findByPublicId(publicId: string, tx?: Tx): Promise<CountWithLines | null>;
  list(
    filter: CountFilter,
    skip: number,
    take: number,
  ): Promise<StockInventoryCount[]>;
  count(filter: CountFilter): Promise<number>;
  /** Locks the count row until the transaction ends. */
  lock(tx: Tx, id: bigint): Promise<void>;
  /**
   * On hand and reserved of the AVAILABLE quant of each product and lot at the location, keyed
   * `productId|lotId`. With `lock`, the quants are locked (FOR UPDATE) for the transaction.
   */
  quants(
    tx: Tx,
    locationId: bigint,
    items: Array<{ productId: bigint; lotId: bigint | null }>,
    lock: boolean,
  ): Promise<Map<string, QuantQty>>;
  create(tx: Tx, data: NewCount): Promise<CountWithLines>;
  /** PENDING_APPROVAL to APPROVED or REJECTED; false when it was no longer pending. */
  review(tx: Tx, id: bigint, data: CountReview): Promise<boolean>;
  /** Reason of the adjustment on the lines with a difference. */
  setLineReason(tx: Tx, countId: bigint, reasonId: bigint): Promise<void>;
  productCosts(tx: Tx, ids: bigint[]): Promise<Map<bigint, string>>;
}

export const quantKey = (productId: bigint, lotId: bigint | null) =>
  `${productId}|${lotId ?? ''}`;
