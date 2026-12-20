import type { Tx } from '../common/transaction.js';
import type {
  ItemCondition,
  PickingStatus,
  PickingType,
  StockLocation,
  StockPicking,
} from '../generated/prisma/client.js';

export const INVENTORY_REPOSITORY = Symbol('INVENTORY_REPOSITORY');

export interface PurchaseForReceipt {
  id: bigint;
  publicId: string;
  status: string;
  lines: Array<{
    purchaseLineId: bigint;
    productId: bigint;
    orderedQty: string;
    receivedQty: string;
    unitCostUsd: string;
  }>;
}

export interface ClaimForReceipt {
  id: bigint;
  publicId: string;
  productId: bigint;
  claimedQty: string;
  status: string;
  /** Already received on earlier return receipts of this claim */
  returnedQty: string;
}

export interface NewMove {
  productId: bigint;
  sourceLocationId: bigint;
  destLocationId: bigint;
  expectedQty: string;
  doneQty: string;
  unitCostUsd: string;
  purchaseLineId: bigint | null;
  lines: Array<{
    lotId: bigint | null;
    sourceLocationId: bigint;
    destLocationId: bigint;
    condition: ItemCondition;
    qty: string;
    scannedByCamera: boolean;
  }>;
}

export interface NewPicking {
  publicId?: string;
  pickingNumber: string;
  pickingType: PickingType;
  sourceLocationId: bigint;
  destLocationId: bigint;
  purchaseId: bigint | null;
  warrantyClaimId: bigint | null;
  reasonId: bigint;
  createdBy: bigint;
  moves: NewMove[];
}

/** Stock and receipt data. Every stock change goes through InventoryService, which calls this. */
export interface InventoryRepository {
  findPickingByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<StockPicking | null>;
  /** Quantity done per product on a picking (to answer an idempotent retry). */
  pickingTotals(tx: Tx, pickingId: bigint): Promise<Map<bigint, string>>;
  listPickings(
    filter: { type?: PickingType | null; status?: PickingStatus | null },
    skip: number,
    take: number,
  ): Promise<StockPicking[]>;
  findPurchase(publicId: string, tx?: Tx): Promise<PurchaseForReceipt | null>;
  /** Locks the order until the transaction ends, so two receipts of it run one after the other. */
  lockPurchase(tx: Tx, id: bigint): Promise<void>;
  findClaim(tx: Tx, publicId: string): Promise<ClaimForReceipt | null>;
  lockClaim(tx: Tx, id: bigint): Promise<void>;
  findLocations(tx: Tx, ids: bigint[]): Promise<StockLocation[]>;
  /** Lots that exist and belong to the product, as "lotId|productId" keys. */
  findLots(
    tx: Tx,
    ids: bigint[],
  ): Promise<Array<{ id: bigint; productId: bigint }>>;
  /** The virtual SUPPLIER or CUSTOMER location of a warehouse, created the first time. */
  virtualLocation(
    tx: Tx,
    warehouseId: bigint,
    type: 'SUPPLIER' | 'CUSTOMER',
  ): Promise<bigint>;
  reasonId(tx: Tx, code: 'PURCHASE_IN' | 'WARRANTY_CUSTODY'): Promise<bigint>;
  nextPickingSequence(tx: Tx): Promise<bigint>;
  /** Creates the picking (COMPLETED), its moves and move lines; returns the picking and move ids by product. */
  createPicking(
    tx: Tx,
    data: NewPicking,
  ): Promise<{ picking: StockPicking; moveIds: Map<bigint, bigint> }>;
  addReceivedQty(tx: Tx, purchaseLineId: bigint, qty: string): Promise<void>;
  setPurchaseStatus(
    tx: Tx,
    id: bigint,
    status: 'RECEIVED' | 'PARTIALLY_RECEIVED',
  ): Promise<void>;
  /** Adds qty to the quant (product, location, lot, condition), creating it if needed; lot qty too. */
  addToQuant(
    tx: Tx,
    row: {
      productId: bigint;
      locationId: bigint;
      lotId: bigint | null;
      condition: ItemCondition;
      qty: string;
    },
  ): Promise<void>;
  createLayer(
    tx: Tx,
    row: {
      productId: bigint;
      stockMoveId: bigint;
      qty: string;
      unitCostUsd: string;
    },
  ): Promise<void>;
  /** Sets Product.qtyAvailable, qtyReserved, qtyInCustody and qtyDamaged from StockQuant. */
  recalcProducts(tx: Tx, productIds: bigint[]): Promise<void>;
}
