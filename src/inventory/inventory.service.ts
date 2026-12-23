import { Inject, Injectable } from '@nestjs/common';
import type { Tx } from '../common/transaction.js';
import { Prisma, type ItemCondition } from '../generated/prisma/client.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import type { CostingMethod } from '../system-parameters/system-parameters.rules.js';
import {
  consumeFifo,
  impliedUntrackedCost,
  remainingCost,
  untrackedQty,
  weightedAverage,
} from './costing.rules.js';
import {
  INVENTORY_REPOSITORY,
  type InventoryRepository,
  type NewMove,
  type OutgoingMove,
} from './inventory.repository.js';

/** Units reserved at one location. */
export interface LocationQty {
  locationId: bigint;
  qty: Prisma.Decimal;
}

/** Reserved units of a sale line to deliver (one move each). */
export interface ReservedIssue {
  saleLineId: bigint;
  productId: bigint;
  locationId: bigint;
  qty: Prisma.Decimal;
}

/** Valued units that entered stock through a move, at their unit cost. */
export interface CostEntry {
  productId: bigint;
  stockMoveId: bigint;
  qty: Prisma.Decimal;
  unitCostUsd: string;
}

export interface StockEntry {
  productId: bigint;
  locationId: bigint;
  lotId: bigint | null;
  condition: ItemCondition;
  qty: Prisma.Decimal;
}

/**
 * The only place that changes stock (SE-07). It runs inside the caller's transaction: quants and the
 * Product totals change together with the document that moved them, or not at all. It also costs
 * every movement of valued (AVAILABLE) units with the COSTING_METHOD parameter: see costing.rules.ts.
 */
@Injectable()
export class InventoryService {
  constructor(
    @Inject(INVENTORY_REPOSITORY) private readonly repo: InventoryRepository,
    private readonly parameters: SystemParameterService,
  ) {}

  /**
   * Costs valued units already on hand that came in through a move: opens a layer each and updates the
   * product cost (weighted average with AVERAGE, average of the layers with FIFO).
   */
  async costIn(tx: Tx, entries: CostEntry[]): Promise<void> {
    const byProduct = groupByProduct(entries.filter((e) => e.qty.gt(0)));
    if (!byProduct.length) return;
    const method = await this.method();
    for (const [productId, group] of byProduct) {
      // The units are already on hand: before the entry there was their total less.
      const { costUsd: current, onHand } = await this.repo.lockProductCost(
        tx,
        productId,
      );
      const before = await this.repo.openLayers(tx, productId);
      const qty = group.reduce((sum, e) => sum.plus(e.qty), ZERO);
      const value = group.reduce(
        (sum, e) => sum.plus(e.qty.mul(e.unitCostUsd)),
        ZERO,
      );
      const onHandBefore = new Prisma.Decimal(onHand).minus(qty);
      const added = [];
      for (const entry of group) {
        const row = {
          productId,
          stockMoveId: entry.stockMoveId,
          qty: entry.qty.toFixed(3),
          unitCostUsd: entry.unitCostUsd,
        };
        await this.repo.createLayer(tx, row);
        added.push({
          id: 0n,
          remainingQty: row.qty,
          unitCostUsd: row.unitCostUsd,
        });
      }
      const cost =
        method === 'AVERAGE'
          ? weightedAverage({
              onHandBefore,
              currentCost: current,
              qty,
              unitCost: value.div(qty),
            })
          : remainingCost(
              [...before, ...added],
              onHand,
              impliedUntrackedCost(before, onHandBefore, current),
            );
      await this.saveCost(tx, productId, current, cost);
    }
  }

  /**
   * Cost of valued units that already left stock: consumes the oldest layers and returns the unit cost
   * of the exit (the product cost with AVERAGE, the cost of the layers taken with FIFO). `pending`
   * is units already on hand whose layer is not open yet (a surplus of the same count), left out.
   */
  private async costOut(
    tx: Tx,
    productId: bigint,
    qty: Prisma.Decimal,
    method: CostingMethod,
    pending: Prisma.Decimal = ZERO,
  ): Promise<string> {
    const locked = await this.repo.lockProductCost(tx, productId);
    const current = locked.costUsd;
    const layers = await this.repo.openLayers(tx, productId);
    // The units have already left: on hand before the exit is what is left plus qty.
    const onHand = new Prisma.Decimal(locked.onHand).minus(pending);
    const onHandBefore = new Prisma.Decimal(onHand).plus(qty);
    const untrackedCost =
      method === 'AVERAGE'
        ? new Prisma.Decimal(current)
        : impliedUntrackedCost(layers, onHandBefore, current);
    const fifo = consumeFifo(
      layers,
      qty,
      untrackedCost,
      untrackedQty(layers, onHandBefore),
    );
    for (const take of fifo.takes)
      await this.repo.consumeLayer(tx, take.layerId, take.qty.toFixed(3));
    if (method === 'AVERAGE') return new Prisma.Decimal(current).toFixed(2);
    const left = layers.map((layer) => {
      const taken = fifo.takes.find((t) => t.layerId === layer.id)?.qty;
      return taken
        ? {
            ...layer,
            remainingQty: new Prisma.Decimal(layer.remainingQty)
              .minus(taken)
              .toString(),
          }
        : layer;
    });
    await this.saveCost(
      tx,
      productId,
      current,
      remainingCost(left, onHand, untrackedCost),
    );
    return fifo.unitCost.toFixed(2);
  }

  private async saveCost(
    tx: Tx,
    productId: bigint,
    current: string,
    cost: Prisma.Decimal,
  ) {
    if (!cost.equals(current))
      await this.repo.setProductCost(tx, productId, cost.toFixed(2));
  }

  /** COSTING_METHOD in force, read once per movement. */
  private method(): Promise<CostingMethod> {
    return this.parameters.get('COSTING_METHOD');
  }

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

  /**
   * Reserves `qty` of a product on its sellable AVAILABLE quants (custody and damaged units are
   * never sold). Quants are locked in id order and each update re-checks the free quantity, so two
   * orders cannot reserve the same units. Null when there are not enough free units: nothing is
   * reserved then. Call `refresh` once the order's lines are done. With `warehouseId`, only that
   * warehouse's shelves count (a counter sale takes the stock of its POS).
   */
  async reserve(
    tx: Tx,
    productId: bigint,
    qty: Prisma.Decimal,
    warehouseId?: bigint,
  ): Promise<LocationQty[] | null> {
    const quants = await this.repo.lockSellableQuants(
      tx,
      productId,
      undefined,
      warehouseId,
    );
    const free = (q: (typeof quants)[number]) =>
      new Prisma.Decimal(q.qtyOnHand).minus(q.qtyReserved);
    const total = quants.reduce((sum, q) => sum.plus(free(q)), ZERO);
    if (total.lt(qty)) return null;
    const byLocation = new Map<bigint, Prisma.Decimal>();
    let left = qty;
    for (const quant of quants) {
      if (left.lte(0)) break;
      const take = Prisma.Decimal.min(left, free(quant));
      if (take.lte(0)) continue;
      if (!(await this.repo.changeReserved(tx, quant.id, take.toFixed(3))))
        return null;
      byLocation.set(
        quant.locationId,
        (byLocation.get(quant.locationId) ?? ZERO).plus(take),
      );
      left = left.minus(take);
    }
    return [...byLocation].map(([locationId, reserved]) => ({
      locationId,
      qty: reserved,
    }));
  }

  /** Gives back units reserved at a location. Throws when the quants hold less reserved than asked. */
  async release(tx: Tx, productId: bigint, held: LocationQty): Promise<void> {
    let left = held.qty;
    for (const quant of await this.repo.lockSellableQuants(
      tx,
      productId,
      held.locationId,
    )) {
      if (left.lte(0)) break;
      const take = Prisma.Decimal.min(left, quant.qtyReserved);
      if (take.lte(0)) continue;
      if (
        !(await this.repo.changeReserved(tx, quant.id, take.neg().toFixed(3)))
      )
        throw new Error(`release: quant ${quant.id} lost its reservation`);
      left = left.minus(take);
    }
    if (left.gt(0))
      throw new Error(
        `release: product ${productId} at location ${held.locationId} lacks ${left.toString()} reserved`,
      );
  }

  /**
   * Delivers reserved units: one OUTGOING_SALE picking for the sale (the picking_salida_unica index
   * allows only one), a move per reserved line and location to the warehouse's customer location,
   * and on hand and reserved go down together. Returns the move id of each item, in order.
   */
  async issueReserved(
    tx: Tx,
    sale: { saleId: bigint; orderNumber: string; userId: bigint },
    items: ReservedIssue[],
  ): Promise<bigint[]> {
    const locations = [...new Set(items.map((i) => i.locationId))];
    const warehouses = await this.repo.locationWarehouses(tx, locations);
    const customer = new Map<bigint, bigint>();
    for (const warehouseId of new Set(warehouses.values()))
      customer.set(
        warehouseId,
        await this.repo.virtualLocation(tx, warehouseId, 'CUSTOMER'),
      );
    const destOf = (locationId: bigint) =>
      customer.get(warehouses.get(locationId)!)!;

    // Lots of each move come from the quants that hold the reservation, taken in product order.
    const ordered = items
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          cmp(a.item.productId, b.item.productId) ||
          cmp(a.item.locationId, b.item.locationId),
      );
    const lines = new Map<number, NewMoveLine[]>();
    const takes: Array<{ quantId: bigint; productId: bigint; qty: string }> =
      [];
    for (const { item, index } of ordered) {
      let left = item.qty;
      const moveLines: NewMoveLine[] = [];
      for (const quant of await this.repo.lockSellableQuants(
        tx,
        item.productId,
        item.locationId,
      )) {
        const already = takes
          .filter((t) => t.quantId === quant.id)
          .reduce((sum, t) => sum.plus(t.qty), ZERO);
        const take = Prisma.Decimal.min(
          left,
          new Prisma.Decimal(quant.qtyReserved).minus(already),
        );
        if (take.lte(0)) continue;
        takes.push({
          quantId: quant.id,
          productId: item.productId,
          qty: take.toFixed(3),
        });
        moveLines.push({
          lotId: quant.lotId,
          sourceLocationId: item.locationId,
          destLocationId: destOf(item.locationId),
          condition: 'AVAILABLE',
          qty: take.toFixed(3),
          scannedByCamera: false,
        });
        left = left.minus(take);
        if (left.lte(0)) break;
      }
      if (left.gt(0))
        throw new Error(
          `issueReserved: product ${item.productId} at location ${item.locationId} lacks ${left.toString()} reserved`,
        );
      lines.set(index, moveLines);
    }
    for (const take of takes) await this.repo.takeReserved(tx, take);
    // One exit per product, whatever the number of shelves it left from.
    const method = await this.method();
    const unitCostOf = new Map<bigint, string>();
    for (const [productId, group] of groupByProduct(items))
      unitCostOf.set(
        productId,
        await this.costOut(
          tx,
          productId,
          group.reduce((sum, i) => sum.plus(i.qty), ZERO),
          method,
        ),
      );

    const first = items[0].locationId;
    const { moveIdList } = await this.repo.createPicking(tx, {
      pickingNumber: `OUT-${sale.orderNumber}`,
      pickingType: 'OUTGOING_SALE',
      sourceLocationId: first,
      destLocationId: destOf(first),
      purchaseId: null,
      warrantyClaimId: null,
      saleId: sale.saleId,
      reasonId: await this.repo.reasonId(tx, 'SALE_OUT'),
      createdBy: sale.userId,
      moves: items.map((item, index) => ({
        productId: item.productId,
        sourceLocationId: item.locationId,
        destLocationId: destOf(item.locationId),
        expectedQty: item.qty.toFixed(3),
        doneQty: item.qty.toFixed(3),
        unitCostUsd: unitCostOf.get(item.productId)!,
        purchaseLineId: null,
        saleLineId: item.saleLineId,
        lines: lines.get(index)!,
      })),
    });
    await this.refresh(
      tx,
      items.map((i) => i.productId),
    );
    return moveIdList;
  }

  /**
   * Gives back the stock-out of an annulled sale (GC-10): one INCOMING_CANCELLATION picking with a
   * move per outgoing move, each reversing it (reverses_move_id is unique, so a move is never
   * reversed twice), and the units back on their original shelf, lot and condition. Returns the
   * reversing move ids; empty when nothing left stock or it was already given back.
   */
  async returnSale(
    tx: Tx,
    sale: { saleId: bigint; orderNumber: string; userId: bigint },
  ): Promise<bigint[]> {
    const moves = await this.repo.saleOutgoingMoves(tx, sale.saleId);
    if (!moves.length) return [];
    const back = (line: OutgoingMove['lines'][number]) => ({
      ...line,
      sourceLocationId: line.destLocationId,
      destLocationId: line.sourceLocationId,
      scannedByCamera: false,
    });
    await this.receive(
      tx,
      moves.flatMap((move) =>
        move.lines.map((line) => ({
          productId: move.productId,
          locationId: line.sourceLocationId,
          lotId: line.lotId,
          condition: line.condition,
          qty: new Prisma.Decimal(line.qty),
        })),
      ),
    );
    const first = moves[0];
    const { moveIdList } = await this.repo.createPicking(tx, {
      pickingNumber: `ANU-${sale.orderNumber}`,
      pickingType: 'INCOMING_CANCELLATION',
      sourceLocationId: first.destLocationId,
      destLocationId: first.sourceLocationId,
      purchaseId: null,
      warrantyClaimId: null,
      saleId: sale.saleId,
      reasonId: await this.repo.reasonId(tx, 'SALE_CANCEL_RETURN'),
      createdBy: sale.userId,
      moves: moves.map((move) => ({
        productId: move.productId,
        sourceLocationId: move.destLocationId,
        destLocationId: move.sourceLocationId,
        expectedQty: move.doneQty,
        doneQty: move.doneQty,
        unitCostUsd: move.unitCostUsd,
        purchaseLineId: null,
        saleLineId: move.saleLineId,
        reversesMoveId: move.id,
        lines: move.lines.map(back),
      })),
    });
    // Units back on the shelf enter at the cost they left with.
    await this.costIn(
      tx,
      moves.map((move, i) => ({
        productId: move.productId,
        stockMoveId: moveIdList[i],
        qty: move.lines
          .filter((l) => l.condition === 'AVAILABLE')
          .reduce((sum, l) => sum.plus(l.qty), ZERO),
        unitCostUsd: move.unitCostUsd,
      })),
    );
    return moveIdList;
  }

  /**
   * Applies the differences of an approved count (SE-08) at one location, on AVAILABLE units: a
   * surplus enters from the warehouse's virtual adjustments location, a shortage leaves to it. One
   * INVENTORY_ADJUSTMENT picking with a move per line. A surplus enters at the product cost; a
   * shortage leaves at the cost COSTING_METHOD gives. Fails with ADJUST_RESERVED when a shortage would leave less on hand than is
   * reserved. Returns the picking.
   */
  async adjust(
    tx: Tx,
    data: {
      locationId: bigint;
      warehouseId: bigint;
      pickingNumber: string;
      reason: 'COUNT_DIFF' | 'SHRINKAGE_DAMAGE';
      userId: bigint;
      lines: Array<{
        productId: bigint;
        lotId: bigint | null;
        difference: Prisma.Decimal;
      }>;
    },
  ) {
    const lines = data.lines
      .filter((l) => !l.difference.isZero())
      .sort(
        (a, b) =>
          cmp(a.productId, b.productId) || cmp(a.lotId ?? 0n, b.lotId ?? 0n),
      );
    if (!lines.length) return null;
    const loss = await this.repo.virtualLocation(
      tx,
      data.warehouseId,
      'INVENTORY_LOSS',
    );
    const method = await this.method();
    const unitCosts: string[] = [];
    // Surplus units added in this loop get their layer at the end: shortages leave them out.
    const pending = new Map<bigint, Prisma.Decimal>();
    for (const line of lines) {
      const row = {
        productId: line.productId,
        locationId: data.locationId,
        lotId: line.lotId,
        condition: 'AVAILABLE' as const,
        qty: line.difference.abs().toFixed(3),
      };
      if (line.difference.isPositive()) {
        await this.repo.addToQuant(tx, row);
        pending.set(
          line.productId,
          (pending.get(line.productId) ?? ZERO).plus(line.difference),
        );
        // A surplus enters at the product cost.
        unitCosts.push(
          new Prisma.Decimal(
            (await this.repo.lockProductCost(tx, line.productId)).costUsd,
          ).toFixed(2),
        );
      } else if (!(await this.repo.removeFromQuant(tx, row)))
        throw new AdjustReservedError(line.productId);
      else
        unitCosts.push(
          await this.costOut(
            tx,
            line.productId,
            line.difference.abs(),
            method,
            pending.get(line.productId),
          ),
        );
    }
    const moves = lines.map((line, i) => {
      const surplus = line.difference.isPositive();
      const from = surplus ? loss : data.locationId;
      const to = surplus ? data.locationId : loss;
      const qty = line.difference.abs().toFixed(3);
      return {
        productId: line.productId,
        sourceLocationId: from,
        destLocationId: to,
        expectedQty: qty,
        doneQty: qty,
        unitCostUsd: unitCosts[i],
        purchaseLineId: null,
        saleLineId: null,
        lines: [
          {
            lotId: line.lotId,
            sourceLocationId: from,
            destLocationId: to,
            condition: 'AVAILABLE' as const,
            qty,
            scannedByCamera: false,
          },
        ],
      };
    });
    const { picking, moveIdList } = await this.repo.createPicking(tx, {
      pickingNumber: data.pickingNumber,
      pickingType: 'INVENTORY_ADJUSTMENT',
      sourceLocationId: loss,
      destLocationId: data.locationId,
      purchaseId: null,
      warrantyClaimId: null,
      saleId: null,
      reasonId: await this.repo.reasonId(tx, data.reason),
      createdBy: data.userId,
      moves,
    });
    await this.costIn(
      tx,
      lines.flatMap((line, i) =>
        line.difference.isPositive()
          ? [
              {
                productId: line.productId,
                stockMoveId: moveIdList[i],
                qty: line.difference,
                unitCostUsd: unitCosts[i],
              },
            ]
          : [],
      ),
    );
    await this.repo.recalcProducts(tx, [
      ...new Set(lines.map((l) => l.productId)),
    ]);
    return picking;
  }

  /** Recalculates Product.qtyAvailable and qtyReserved after reserving or releasing. */
  refresh(tx: Tx, productIds: bigint[]): Promise<void> {
    return this.repo.recalcProducts(tx, [...new Set(productIds)]);
  }
}

const ZERO = new Prisma.Decimal(0);

/** A shortage would leave fewer units on hand than are reserved at the location. */
export class AdjustReservedError extends Error {
  constructor(readonly productId: bigint) {
    super('ADJUST_RESERVED');
  }
}
type NewMoveLine = NewMove['lines'][number];

/** Items grouped by product, in product order (the lock order of costing). */
function groupByProduct<T extends { productId: bigint }>(
  items: T[],
): Array<[bigint, T[]]> {
  const groups = new Map<bigint, T[]>();
  for (const item of items)
    groups.set(item.productId, [...(groups.get(item.productId) ?? []), item]);
  return [...groups].sort((a, b) => cmp(a[0], b[0]));
}

function cmp(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function key(e: StockEntry): string {
  return `${e.productId.toString().padStart(20, '0')}|${e.locationId.toString().padStart(20, '0')}|${e.lotId ?? ''}|${e.condition}`;
}
