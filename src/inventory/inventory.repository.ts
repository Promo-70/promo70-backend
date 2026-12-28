import type { Tx } from '../common/transaction.js';
import type { OpenLayer } from './costing.rules.js';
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
  saleLineId?: bigint | null;
  /** Move this one reverses (unique: a move is reversed once). */
  reversesMoveId?: bigint | null;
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
  /** Sale an OUTGOING_SALE picking delivers (one per sale, picking_salida_unica). */
  saleId?: bigint | null;
  reasonId: bigint;
  createdBy: bigint;
  moves: NewMove[];
}

/** A move of a sale's stock-out, to reverse when the sale is annulled. */
export interface OutgoingMove {
  id: bigint;
  productId: bigint;
  sourceLocationId: bigint;
  destLocationId: bigint;
  doneQty: string;
  unitCostUsd: string;
  saleLineId: bigint | null;
  lines: NewMove['lines'];
}

/** Units a warranty claim brought back, by where they were put (INCOMING_RETURN move lines). */
export interface ClaimReturnLine {
  productId: bigint;
  locationId: bigint;
  warehouseId: bigint;
  lotId: bigint | null;
  condition: ItemCondition;
  qty: string;
}

/** A sellable AVAILABLE quant, locked for the transaction. */
export interface LockedQuant {
  id: bigint;
  locationId: bigint;
  lotId: bigint | null;
  qtyOnHand: string;
  qtyReserved: string;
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
  /**
   * Moves the claim from one status to another (SC-02: UNDER_REVIEW to IN_CUSTODY once every
   * claimed unit is back); false when it was no longer in `from`.
   */
  setClaimStatus(
    tx: Tx,
    id: bigint,
    from: 'UNDER_REVIEW',
    to: 'IN_CUSTODY',
    now: Date,
  ): Promise<boolean>;
  /**
   * What the claim's INCOMING_RETURN pickings (not cancelled) put in stock, summed by product,
   * location, lot and condition.
   */
  claimReturnLines(tx: Tx, claimId: bigint): Promise<ClaimReturnLine[]>;
  /** First active DAMAGED location of the warehouse, or null. */
  damagedLocation(tx: Tx, warehouseId: bigint): Promise<bigint | null>;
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
    type: 'SUPPLIER' | 'CUSTOMER' | 'INVENTORY_LOSS',
  ): Promise<bigint>;
  reasonId(
    tx: Tx,
    code:
      | 'PURCHASE_IN'
      | 'WARRANTY_CUSTODY'
      | 'SALE_OUT'
      | 'SALE_CANCEL_RETURN'
      | 'COUNT_DIFF'
      | 'SHRINKAGE_DAMAGE'
      | 'WARRANTY_RETURN'
      | 'WARRANTY_SCRAP'
      | 'WARRANTY_REPLACEMENT',
  ): Promise<bigint>;
  /**
   * Moves of the sale's stock-out (OUTGOING_SALE, not cancelled) that no move reverses yet, with
   * their move lines, in id order.
   */
  saleOutgoingMoves(tx: Tx, saleId: bigint): Promise<OutgoingMove[]>;
  nextPickingSequence(tx: Tx): Promise<bigint>;
  /** Creates the picking (COMPLETED), its moves and move lines; returns the picking and move ids by product and in input order. */
  createPicking(
    tx: Tx,
    data: NewPicking,
  ): Promise<{
    picking: StockPicking;
    moveIds: Map<bigint, bigint>;
    moveIdList: bigint[];
  }>;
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
  /**
   * Takes free units out of the quant; false when it does not exist or what would stay on hand
   * would not cover its reserved units. Lot qty too.
   */
  removeFromQuant(
    tx: Tx,
    row: {
      productId: bigint;
      locationId: bigint;
      lotId: bigint | null;
      condition: ItemCondition;
      qty: string;
    },
  ): Promise<boolean>;
  createLayer(
    tx: Tx,
    row: {
      productId: bigint;
      stockMoveId: bigint;
      qty: string;
      unitCostUsd: string;
    },
  ): Promise<void>;
  /**
   * Product.cost_usd and the valued units on hand (AVAILABLE quants of the product in every
   * location), locking the product row so its cost changes one movement at a time.
   */
  lockProductCost(
    tx: Tx,
    productId: bigint,
  ): Promise<{ costUsd: string; onHand: string }>;
  setProductCost(tx: Tx, productId: bigint, costUsd: string): Promise<void>;
  /** Layers with units left, oldest first, locked FOR UPDATE. */
  openLayers(tx: Tx, productId: bigint): Promise<OpenLayer[]>;
  /** Takes qty from a layer's remaining units. */
  consumeLayer(tx: Tx, layerId: bigint, qty: string): Promise<void>;
  /** Sets Product.qtyAvailable, qtyReserved, qtyInCustody and qtyDamaged from StockQuant. */
  recalcProducts(tx: Tx, productIds: bigint[]): Promise<void>;
  /**
   * Sellable AVAILABLE quants of a product (optionally of one location or one warehouse), locked
   * FOR UPDATE in id order, so two orders for the same product queue instead of reading the same
   * free quantity.
   */
  lockSellableQuants(
    tx: Tx,
    productId: bigint,
    locationId?: bigint,
    warehouseId?: bigint,
  ): Promise<LockedQuant[]>;
  /** Adds (qty > 0) or removes (qty < 0) reserved units; false when the quant lacks free or reserved units. */
  changeReserved(tx: Tx, quantId: bigint, qty: string): Promise<boolean>;
  /** Takes reserved units out of the quant (on hand and reserved go down together); fails with INSUFFICIENT_STOCK. */
  takeReserved(
    tx: Tx,
    quant: { quantId: bigint; productId: bigint; qty: string },
  ): Promise<void>;
  /** Takes free (not reserved) units out of a sellable quant; fails with INSUFFICIENT_STOCK. */
  takeFree(
    tx: Tx,
    quant: { quantId: bigint; productId: bigint; qty: string },
  ): Promise<void>;
  /** Warehouse of each location. */
  locationWarehouses(tx: Tx, ids: bigint[]): Promise<Map<bigint, bigint>>;
}
