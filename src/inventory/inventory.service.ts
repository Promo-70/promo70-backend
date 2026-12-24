import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { conflictError } from '../common/errors.js';
import type { Tx } from '../common/transaction.js';
import {
  Prisma,
  type ItemCondition,
  type StockPicking,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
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

/** The warranty claim a stock movement belongs to (SC-02). */
export interface ClaimRef {
  claimId: bigint;
  claimNumber: string;
  userId: bigint;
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
   *
   * `keep` holds, per sale line, units that must not come back as AVAILABLE because they already
   * returned another way (a credited warranty claim took them into custody and then to DAMAGED,
   * SC-02): the reversal of that line's moves is that much smaller, last move lines first.
   */
  async returnSale(
    tx: Tx,
    sale: { saleId: bigint; orderNumber: string; userId: bigint },
    keep: ReadonlyMap<bigint, Prisma.Decimal> = new Map(),
  ): Promise<bigint[]> {
    const left = new Map(keep);
    const moves = (await this.repo.saleOutgoingMoves(tx, sale.saleId)).flatMap(
      (move): OutgoingMove[] => {
        const held =
          move.saleLineId == null ? ZERO : (left.get(move.saleLineId) ?? ZERO);
        if (held.lte(0)) return [move];
        const kept = Prisma.Decimal.min(held, move.doneQty);
        left.set(move.saleLineId!, held.minus(kept));
        const qty = new Prisma.Decimal(move.doneQty).minus(kept);
        if (qty.lte(0)) return [];
        return [
          {
            ...move,
            doneQty: qty.toFixed(3),
            lines: trimLines(move.lines, kept),
          },
        ];
      },
    );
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

  /**
   * Destination of the units a warranty claim brought back, once it is decided (SC-02 RF-05/RF-06).
   * `CUSTOMER`: a rejected claim hands the part back, whatever its condition: one OUTGOING_WARRANTY
   * picking to the warehouse's CUSTOMER location, reason WARRANTY_RETURN. `DAMAGED`: a credited or
   * replaced part belongs to the company and is never sold again: the units still IN_CUSTODY go to
   * the warehouse's DAMAGED location as DAMAGED (INTERNAL_TRANSFER, reason WARRANTY_SCRAP); units
   * received as DAMAGED stay where they are. Fails with CONFLICT when the units are no longer where
   * they were received or the warehouse has no DAMAGED location. Null when nothing had to move.
   */
  async releaseClaimUnits(
    tx: Tx,
    claim: ClaimRef,
    to: 'CUSTOMER' | 'DAMAGED',
  ): Promise<StockPicking | null> {
    const lines = (await this.repo.claimReturnLines(tx, claim.claimId))
      .filter((l) => to === 'CUSTOMER' || l.condition === 'IN_CUSTODY')
      .sort(
        (a, b) =>
          cmp(a.productId, b.productId) ||
          cmp(a.locationId, b.locationId) ||
          cmp(a.lotId ?? 0n, b.lotId ?? 0n),
      );
    if (!lines.length) return null;
    const destOf = new Map<bigint, bigint>();
    for (const warehouseId of new Set(lines.map((l) => l.warehouseId))) {
      const dest =
        to === 'CUSTOMER'
          ? await this.repo.virtualLocation(tx, warehouseId, 'CUSTOMER')
          : await this.repo.damagedLocation(tx, warehouseId);
      if (dest == null)
        throw conflictError(
          'resolutionType',
          t('errors.inventory.noDamagedLocation'),
        );
      destOf.set(warehouseId, dest);
    }
    const condition = (line: (typeof lines)[number]): ItemCondition =>
      to === 'DAMAGED' ? 'DAMAGED' : line.condition;
    for (const line of lines) {
      const row = {
        productId: line.productId,
        locationId: line.locationId,
        lotId: line.lotId,
        condition: line.condition,
        qty: new Prisma.Decimal(line.qty).toFixed(3),
      };
      if (!(await this.repo.removeFromQuant(tx, row)))
        throw conflictError(
          'claimPublicId',
          t('errors.inventory.custodyMissing'),
        );
      if (to === 'DAMAGED')
        await this.repo.addToQuant(tx, {
          ...row,
          locationId: destOf.get(line.warehouseId)!,
          condition: 'DAMAGED',
        });
    }
    const first = lines[0];
    const { picking } = await this.repo.createPicking(tx, {
      pickingNumber: `${to === 'CUSTOMER' ? 'DEVCLI' : 'BAJA'}-${claim.claimNumber}`,
      pickingType:
        to === 'CUSTOMER' ? 'OUTGOING_WARRANTY' : 'INTERNAL_TRANSFER',
      sourceLocationId: first.locationId,
      destLocationId: destOf.get(first.warehouseId)!,
      purchaseId: null,
      warrantyClaimId: claim.claimId,
      saleId: null,
      reasonId: await this.repo.reasonId(
        tx,
        to === 'CUSTOMER' ? 'WARRANTY_RETURN' : 'WARRANTY_SCRAP',
      ),
      createdBy: claim.userId,
      moves: lines.map((line) => {
        const qty = new Prisma.Decimal(line.qty).toFixed(3);
        const dest = destOf.get(line.warehouseId)!;
        return {
          productId: line.productId,
          sourceLocationId: line.locationId,
          destLocationId: dest,
          expectedQty: qty,
          doneQty: qty,
          // Units in custody carry no cost layer, as on their return receipt.
          unitCostUsd: '0',
          purchaseLineId: null,
          saleLineId: null,
          lines: [
            {
              lotId: line.lotId,
              sourceLocationId: line.locationId,
              destLocationId: dest,
              condition: condition(line),
              qty,
              scannedByCamera: false,
            },
          ],
        };
      }),
    });
    await this.repo.recalcProducts(tx, [
      ...new Set(lines.map((l) => l.productId)),
    ]);
    return picking;
  }

  /**
   * The new unit of an approved REPLACEMENT claim (SC-02 RF-07), from the warehouse that received
   * the claimed part: free AVAILABLE units of its sellable quants (locked in id order; reserved
   * units are never taken) leave in one OUTGOING_WARRANTY picking to the warehouse's CUSTOMER
   * location, reason WARRANTY_REPLACEMENT, costed by COSTING_METHOD like a sale exit. Null when the
   * warehouse lacks free units: nothing moves then.
   */
  async issueReplacement(
    tx: Tx,
    claim: ClaimRef,
    item: { productId: bigint; qty: Prisma.Decimal },
  ): Promise<StockPicking | null> {
    const received = await this.repo.claimReturnLines(tx, claim.claimId);
    if (!received.length)
      throw conflictError(
        'claimPublicId',
        t('errors.inventory.custodyMissing'),
      );
    const warehouseId = received[0].warehouseId;
    const quants = await this.repo.lockSellableQuants(
      tx,
      item.productId,
      undefined,
      warehouseId,
    );
    const free = (q: (typeof quants)[number]) =>
      new Prisma.Decimal(q.qtyOnHand).minus(q.qtyReserved);
    if (quants.reduce((sum, q) => sum.plus(free(q)), ZERO).lt(item.qty))
      return null;
    const takes: Array<{
      quantId: bigint;
      locationId: bigint;
      lotId: bigint | null;
      qty: Prisma.Decimal;
    }> = [];
    let left = item.qty;
    for (const quant of quants) {
      if (left.lte(0)) break;
      const take = Prisma.Decimal.min(left, free(quant));
      if (take.lte(0)) continue;
      takes.push({
        quantId: quant.id,
        locationId: quant.locationId,
        lotId: quant.lotId,
        qty: take,
      });
      left = left.minus(take);
    }
    for (const take of takes)
      await this.repo.takeFree(tx, {
        quantId: take.quantId,
        productId: item.productId,
        qty: take.qty.toFixed(3),
      });
    const customer = await this.repo.virtualLocation(
      tx,
      warehouseId,
      'CUSTOMER',
    );
    // Costed like a sale exit: consumes the oldest layers (COSTING_METHOD).
    const cost = await this.costOut(
      tx,
      item.productId,
      item.qty,
      await this.method(),
    );
    const locations = [...new Set(takes.map((x) => x.locationId))];
    const { picking } = await this.repo.createPicking(tx, {
      pickingNumber: `REEMP-${claim.claimNumber}`,
      pickingType: 'OUTGOING_WARRANTY',
      sourceLocationId: locations[0],
      destLocationId: customer,
      purchaseId: null,
      warrantyClaimId: claim.claimId,
      saleId: null,
      reasonId: await this.repo.reasonId(tx, 'WARRANTY_REPLACEMENT'),
      createdBy: claim.userId,
      moves: locations.map((locationId) => {
        const here = takes.filter((x) => x.locationId === locationId);
        const qty = here.reduce((sum, x) => sum.plus(x.qty), ZERO).toFixed(3);
        return {
          productId: item.productId,
          sourceLocationId: locationId,
          destLocationId: customer,
          expectedQty: qty,
          doneQty: qty,
          unitCostUsd: cost,
          purchaseLineId: null,
          saleLineId: null,
          lines: here.map((x) => ({
            lotId: x.lotId,
            sourceLocationId: locationId,
            destLocationId: customer,
            condition: 'AVAILABLE' as const,
            qty: x.qty.toFixed(3),
            scannedByCamera: false,
          })),
        };
      }),
    });
    await this.refresh(tx, [item.productId]);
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

/** The move lines without their last `qty` units (taken from the last lines first). */
function trimLines(
  lines: OutgoingMove['lines'],
  qty: Prisma.Decimal,
): OutgoingMove['lines'] {
  let drop = qty;
  const kept: OutgoingMove['lines'] = [];
  for (const line of [...lines].reverse()) {
    const take = Prisma.Decimal.min(drop, line.qty);
    drop = drop.minus(take);
    const rest = new Prisma.Decimal(line.qty).minus(take);
    if (rest.gt(0)) kept.unshift({ ...line, qty: rest.toFixed(3) });
  }
  return kept;
}

function cmp(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function key(e: StockEntry): string {
  return `${e.productId.toString().padStart(20, '0')}|${e.locationId.toString().padStart(20, '0')}|${e.lotId ?? ''}|${e.condition}`;
}
