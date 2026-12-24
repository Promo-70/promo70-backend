import type { Tx } from '../../common/transaction.js';
import type { OpenLayer } from '../costing.rules.js';
import {
  Prisma,
  type ItemCondition,
  type StockLocation,
  type StockPicking,
} from '../../generated/prisma/client.js';
import type {
  ClaimForReceipt,
  ClaimReturnLine,
  InventoryRepository,
  LockedQuant,
  NewPicking,
  PurchaseForReceipt,
} from '../inventory.repository.js';

/** A sellable AVAILABLE quant for reservation tests. */
export interface FakeQuant {
  id: bigint;
  productId: bigint;
  locationId: bigint;
  lotId: bigint | null;
  qtyOnHand: string;
  qtyReserved: string;
}

const location = (
  id: bigint,
  locationType: StockLocation['locationType'],
  isSellable: boolean,
  warehouseId = 1n,
): StockLocation =>
  ({
    id,
    publicId: `loc-${id}`,
    warehouseId,
    parentId: null,
    code: `L${id}`,
    name: `L${id}`,
    locationType,
    isSellable,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  }) as StockLocation;

/** In-memory stock to test ReceivingService and InventoryService without a database. */
export class FakeInventoryRepository implements InventoryRepository {
  purchases: PurchaseForReceipt[] = [
    {
      id: 1n,
      publicId: 'po-1',
      status: 'APPROVED',
      lines: [
        {
          purchaseLineId: 11n,
          productId: 100n,
          orderedQty: '10.000',
          receivedQty: '0',
          unitCostUsd: '4.50',
        },
        {
          purchaseLineId: 12n,
          productId: 200n,
          orderedQty: '5.000',
          receivedQty: '0',
          unitCostUsd: '9.00',
        },
      ],
    },
  ];
  claims: Array<Omit<ClaimForReceipt, 'returnedQty'>> = [
    {
      id: 5n,
      publicId: 'claim-1',
      productId: 100n,
      claimedQty: '2.000',
      status: 'UNDER_REVIEW',
    },
  ];
  locations: StockLocation[] = [
    location(1n, 'INTERNAL', true),
    location(2n, 'DAMAGED', false),
    location(3n, 'CUSTODY', false),
    location(9n, 'INTERNAL', true, 2n),
  ];
  lots = [{ id: 70n, productId: 100n }];
  pickings: Array<StockPicking & { moves: NewPicking['moves'] }> = [];
  quants = new Map<string, string>();
  layers: Array<{
    productId: bigint;
    stockMoveId: bigint;
    qty: string;
    unitCostUsd: string;
  }> = [];
  /** Remaining units of each layer, by index in `layers` (layer id = index + 1). */
  layerRemaining: string[] = [];
  /** Product.cost_usd; '0.00' when not set. */
  costs = new Map<bigint, string>();
  products = new Map<
    bigint,
    { available: string; inCustody: string; damaged: string }
  >();
  /** Sellable AVAILABLE quants used by reserve, release and issue (separate from `quants`). */
  sellable: FakeQuant[] = [];
  sequence = 0n;
  /** Set to make the next quant update fail, to test that nothing is kept. */
  failOnQuant = false;

  findPickingByPublicId(publicId: string) {
    const found = this.pickings.find((p) => p.publicId === publicId);
    return Promise.resolve(found ? strip(found) : null);
  }

  pickingTotals(_tx: Tx, pickingId: bigint) {
    const picking = this.pickings.find((p) => p.id === pickingId)!;
    return Promise.resolve(
      new Map(picking.moves.map((m) => [m.productId, m.doneQty])),
    );
  }

  listPickings(filter: { type?: string | null }, skip: number, take: number) {
    return Promise.resolve(
      this.pickings
        .filter((p) => !filter.type || p.pickingType === filter.type)
        .map(strip)
        .slice(skip, skip + take),
    );
  }

  findPurchase(publicId: string) {
    const found = this.purchases.find((p) => p.publicId === publicId);
    return Promise.resolve(
      found ? { ...found, lines: found.lines.map((l) => ({ ...l })) } : null,
    );
  }

  lockPurchase() {
    return Promise.resolve();
  }

  findClaim(_tx: Tx, publicId: string) {
    const claim = this.claims.find((c) => c.publicId === publicId);
    if (!claim) return Promise.resolve(null);
    const returned = this.pickings
      .filter(
        (p) =>
          p.warrantyClaimId === claim.id && p.pickingType === 'INCOMING_RETURN',
      )
      .flatMap((p) => p.moves)
      .reduce((sum, m) => sum.plus(m.doneQty), new Prisma.Decimal(0));
    return Promise.resolve({ ...claim, returnedQty: returned.toString() });
  }

  lockClaim() {
    return Promise.resolve();
  }

  setClaimStatus(_tx: Tx, id: bigint, from: string, to: string) {
    const claim = this.claims.find((c) => c.id === id);
    if (!claim || claim.status !== from) return Promise.resolve(false);
    claim.status = to;
    return Promise.resolve(true);
  }

  claimReturnLines(_tx: Tx, claimId: bigint): Promise<ClaimReturnLine[]> {
    const sums = new Map<string, ClaimReturnLine>();
    for (const picking of this.pickings.filter(
      (p) =>
        p.warrantyClaimId === claimId && p.pickingType === 'INCOMING_RETURN',
    ))
      for (const move of picking.moves)
        for (const line of move.lines) {
          const key = `${move.productId}|${line.destLocationId}|${line.lotId ?? ''}|${line.condition}`;
          const before = sums.get(key);
          sums.set(key, {
            productId: move.productId,
            locationId: line.destLocationId,
            warehouseId: this.locations.find(
              (l) => l.id === line.destLocationId,
            )!.warehouseId,
            lotId: line.lotId,
            condition: line.condition,
            qty: new Prisma.Decimal(before?.qty ?? 0).plus(line.qty).toString(),
          });
        }
    return Promise.resolve([...sums.values()]);
  }

  damagedLocation(_tx: Tx, warehouseId: bigint) {
    return Promise.resolve(
      this.locations.find(
        (l) =>
          l.warehouseId === warehouseId &&
          l.locationType === 'DAMAGED' &&
          l.isActive,
      )?.id ?? null,
    );
  }

  findLocations(_tx: Tx, ids: bigint[]) {
    return Promise.resolve(this.locations.filter((l) => ids.includes(l.id)));
  }

  findLots(_tx: Tx, ids: bigint[]) {
    return Promise.resolve(this.lots.filter((l) => ids.includes(l.id)));
  }

  virtualLocation(
    _tx: Tx,
    warehouseId: bigint,
    type: 'SUPPLIER' | 'CUSTOMER' | 'INVENTORY_LOSS',
  ) {
    const base = { SUPPLIER: 900n, CUSTOMER: 950n, INVENTORY_LOSS: 980n }[type];
    return Promise.resolve(base + warehouseId);
  }

  reasonId(_tx: Tx, code: string) {
    return Promise.resolve(code === 'PURCHASE_IN' ? 1n : 2n);
  }

  saleOutgoingMoves(_tx: Tx, saleId: bigint) {
    const reversed = new Set(
      this.pickings.flatMap((p) =>
        p.moves.flatMap((m) => (m.reversesMoveId ? [m.reversesMoveId] : [])),
      ),
    );
    return Promise.resolve(
      this.pickings
        .filter((p) => p.pickingType === 'OUTGOING_SALE' && p.saleId === saleId)
        .flatMap((p) =>
          p.moves.map((m, i) => ({
            id: p.id * 100n + BigInt(i),
            productId: m.productId,
            sourceLocationId: m.sourceLocationId,
            destLocationId: m.destLocationId,
            doneQty: m.doneQty,
            unitCostUsd: m.unitCostUsd,
            saleLineId: m.saleLineId ?? null,
            lines: m.lines,
          })),
        )
        .filter((m) => !reversed.has(m.id)),
    );
  }

  nextPickingSequence() {
    return Promise.resolve(++this.sequence);
  }

  createPicking(_tx: Tx, data: NewPicking) {
    const id = BigInt(this.pickings.length + 1);
    const picking = {
      id,
      publicId: data.publicId ?? `pick-${id}`,
      pickingNumber: data.pickingNumber,
      pickingType: data.pickingType,
      status: 'COMPLETED',
      sourceLocationId: data.sourceLocationId,
      destLocationId: data.destLocationId,
      purchaseId: data.purchaseId,
      saleId: data.saleId ?? null,
      warrantyClaimId: data.warrantyClaimId,
      inventoryCountId: null,
      reasonId: data.reasonId,
      createdBy: data.createdBy,
      approvedBy: null,
      approvalReason: null,
      createdAt: new Date(),
      completedAt: new Date(),
      updatedAt: new Date(),
      moves: data.moves,
    } as StockPicking & { moves: NewPicking['moves'] };
    if (
      data.pickingType === 'OUTGOING_SALE' &&
      this.pickings.some(
        (p) => p.pickingType === 'OUTGOING_SALE' && p.saleId === data.saleId,
      )
    )
      return Promise.reject(new Error('picking_salida_unica'));
    this.pickings.push(picking);
    const moveIdList = data.moves.map((_m, i) => id * 100n + BigInt(i));
    return Promise.resolve({
      picking: strip(picking),
      moveIds: new Map(data.moves.map((m, i) => [m.productId, moveIdList[i]])),
      moveIdList,
    });
  }

  addReceivedQty(_tx: Tx, purchaseLineId: bigint, qty: string) {
    const line = this.purchases
      .flatMap((p) => p.lines)
      .find((l) => l.purchaseLineId === purchaseLineId)!;
    line.receivedQty = new Prisma.Decimal(line.receivedQty)
      .plus(qty)
      .toString();
    return Promise.resolve();
  }

  setPurchaseStatus(_tx: Tx, id: bigint, status: string) {
    this.purchases.find((p) => p.id === id)!.status = status;
    return Promise.resolve();
  }

  addToQuant(
    _tx: Tx,
    row: {
      productId: bigint;
      locationId: bigint;
      lotId: bigint | null;
      condition: ItemCondition;
      qty: string;
    },
  ) {
    if (this.failOnQuant) return Promise.reject(new Error('quant failed'));
    const key = `${row.productId}|${row.locationId}|${row.lotId ?? ''}|${row.condition}`;
    this.quants.set(
      key,
      new Prisma.Decimal(this.quants.get(key) ?? 0).plus(row.qty).toString(),
    );
    return Promise.resolve();
  }

  /** Reserved units per quant key, for removeFromQuant (counts, SE-08). */
  reserved = new Map<string, string>();

  removeFromQuant(
    _tx: Tx,
    row: {
      productId: bigint;
      locationId: bigint;
      lotId: bigint | null;
      condition: ItemCondition;
      qty: string;
    },
  ) {
    if (this.failOnQuant) return Promise.reject(new Error('quant failed'));
    const key = `${row.productId}|${row.locationId}|${row.lotId ?? ''}|${row.condition}`;
    const onHand = this.quants.get(key);
    if (onHand == null) return Promise.resolve(false);
    const left = new Prisma.Decimal(onHand).minus(row.qty);
    if (left.lessThan(this.reserved.get(key) ?? 0))
      return Promise.resolve(false);
    this.quants.set(key, left.toString());
    return Promise.resolve(true);
  }

  createLayer(
    _tx: Tx,
    row: {
      productId: bigint;
      stockMoveId: bigint;
      qty: string;
      unitCostUsd: string;
    },
  ) {
    this.layers.push(row);
    this.layerRemaining.push(row.qty);
    return Promise.resolve();
  }

  async lockProductCost(_tx: Tx, productId: bigint) {
    return {
      costUsd: this.costs.get(productId) ?? '0.00',
      onHand: await this.valuedOnHand(productId),
    };
  }

  setProductCost(_tx: Tx, productId: bigint, costUsd: string) {
    this.costs.set(productId, costUsd);
    return Promise.resolve();
  }

  /** AVAILABLE units of the product in `quants` and `sellable`. */
  private valuedOnHand(productId: bigint) {
    const fromQuants = [...this.quants]
      .filter(([key]) => {
        const [p, , , c] = key.split('|');
        return BigInt(p) === productId && c === 'AVAILABLE';
      })
      .reduce((total, [, qty]) => total.plus(qty), new Prisma.Decimal(0));
    const fromSellable = this.sellable
      .filter((q) => q.productId === productId)
      .reduce((total, q) => total.plus(q.qtyOnHand), new Prisma.Decimal(0));
    return Promise.resolve(fromQuants.plus(fromSellable).toString());
  }

  openLayers(_tx: Tx, productId: bigint): Promise<OpenLayer[]> {
    return Promise.resolve(
      this.layers.flatMap((layer, i) =>
        layer.productId === productId &&
        new Prisma.Decimal(this.layerRemaining[i]).gt(0)
          ? [
              {
                id: BigInt(i + 1),
                remainingQty: this.layerRemaining[i],
                unitCostUsd: layer.unitCostUsd,
              },
            ]
          : [],
      ),
    );
  }

  consumeLayer(_tx: Tx, layerId: bigint, qty: string) {
    const i = Number(layerId) - 1;
    this.layerRemaining[i] = new Prisma.Decimal(this.layerRemaining[i])
      .minus(qty)
      .toString();
    return Promise.resolve();
  }

  recalcProducts(_tx: Tx, productIds: bigint[]) {
    for (const productId of productIds) {
      const sum = (pick: (locationId: bigint, condition: string) => boolean) =>
        [...this.quants]
          .filter(([key]) => {
            const [p, l, , c] = key.split('|');
            return BigInt(p) === productId && pick(BigInt(l), c);
          })
          .reduce((total, [, qty]) => total.plus(qty), new Prisma.Decimal(0))
          .toString();
      const sellable = (locationId: bigint) =>
        this.locations.find((l) => l.id === locationId)?.isSellable ?? false;
      this.products.set(productId, {
        available: sum((l, c) => c === 'AVAILABLE' && sellable(l)),
        inCustody: sum((_l, c) => c === 'IN_CUSTODY'),
        damaged: sum((_l, c) => c === 'DAMAGED'),
      });
    }
    return Promise.resolve();
  }

  lockSellableQuants(
    _tx: Tx,
    productId: bigint,
    locationId?: bigint,
    warehouseId?: bigint,
  ): Promise<LockedQuant[]> {
    const warehouseOf = (id: bigint) =>
      this.locations.find((l) => l.id === id)?.warehouseId;
    return Promise.resolve(
      this.sellable
        .filter(
          (q) =>
            q.productId === productId &&
            (locationId == null || q.locationId === locationId) &&
            (warehouseId == null || warehouseOf(q.locationId) === warehouseId),
        )
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map(({ productId: _p, ...q }) => ({ ...q })),
    );
  }

  changeReserved(_tx: Tx, quantId: bigint, qty: string) {
    const quant = this.sellable.find((q) => q.id === quantId)!;
    const reserved = new Prisma.Decimal(quant.qtyReserved).plus(qty);
    if (reserved.lt(0) || reserved.gt(quant.qtyOnHand))
      return Promise.resolve(false);
    quant.qtyReserved = reserved.toString();
    return Promise.resolve(true);
  }

  takeReserved(
    _tx: Tx,
    row: { quantId: bigint; productId: bigint; qty: string },
  ) {
    const quant = this.sellable.find((q) => q.id === row.quantId)!;
    if (new Prisma.Decimal(quant.qtyReserved).lt(row.qty))
      return Promise.reject(new Error('INSUFFICIENT_STOCK'));
    quant.qtyReserved = new Prisma.Decimal(quant.qtyReserved)
      .minus(row.qty)
      .toString();
    quant.qtyOnHand = new Prisma.Decimal(quant.qtyOnHand)
      .minus(row.qty)
      .toString();
    return Promise.resolve();
  }

  takeFree(_tx: Tx, row: { quantId: bigint; productId: bigint; qty: string }) {
    const quant = this.sellable.find((q) => q.id === row.quantId)!;
    const free = new Prisma.Decimal(quant.qtyOnHand).minus(quant.qtyReserved);
    if (free.lt(row.qty))
      return Promise.reject(new Error('INSUFFICIENT_STOCK'));
    quant.qtyOnHand = new Prisma.Decimal(quant.qtyOnHand)
      .minus(row.qty)
      .toString();
    return Promise.resolve();
  }

  locationWarehouses(_tx: Tx, ids: bigint[]) {
    return Promise.resolve(
      new Map(
        this.locations
          .filter((l) => ids.includes(l.id))
          .map((l) => [l.id, l.warehouseId]),
      ),
    );
  }
}

function strip(picking: StockPicking & { moves?: unknown }): StockPicking {
  const { moves: _moves, ...rest } = picking;
  return rest;
}
