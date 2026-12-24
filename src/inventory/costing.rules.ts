import { Prisma } from '../generated/prisma/client.js';

/**
 * Inventory costing (Product.cost_usd and StockMove.unit_cost_usd). Valued stock is the AVAILABLE
 * units: custody and damaged units carry no cost layer. Every entry of valued stock opens a layer
 * (StockLayer) and every exit consumes the oldest layers, whatever the method, so switching
 * COSTING_METHOD later finds the layers up to date. The method only decides the cost:
 *
 * - AVERAGE: an entry moves the product cost to the weighted average of what was on hand and what
 *   came in; an exit leaves at that cost and does not change it.
 * - FIFO: an exit leaves at the cost of the layers it consumes; after any entry or exit the product
 *   cost is the average of what remains in the layers.
 *
 * Units on hand without a layer (stock loaded before layers existed) are the oldest: an exit takes
 * them first. Their unit cost is what the product cost implies once the layers are taken out of it
 * (impliedUntrackedCost), so with FIFO they keep the cost they had before any layer.
 * Amounts are USD with 2 decimals, ROUND_HALF_UP; quantities keep 3.
 */

export interface OpenLayer {
  id: bigint;
  remainingQty: string;
  unitCostUsd: string;
}

/** A decimal amount, as a Decimal or its text. */
type Amount = Prisma.Decimal | string;

const ZERO = new Prisma.Decimal(0);
const money = (value: Prisma.Decimal) =>
  value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/**
 * AVERAGE entry: (on hand before × current cost + qty in × unit cost) / (on hand before + qty in).
 * Negative or zero stock before the entry leaves the entry cost.
 */
export function weightedAverage(input: {
  onHandBefore: Amount;
  currentCost: Amount;
  qty: Amount;
  unitCost: Amount;
}): Prisma.Decimal {
  const before = Prisma.Decimal.max(
    ZERO,
    new Prisma.Decimal(input.onHandBefore),
  );
  const qty = new Prisma.Decimal(input.qty);
  const total = before.plus(qty);
  if (total.lte(0)) return money(new Prisma.Decimal(input.unitCost));
  return money(
    before.mul(input.currentCost).plus(qty.mul(input.unitCost)).div(total),
  );
}

/**
 * Consumes `qty`: first the `untracked` units on hand that no layer covers, then the layers oldest
 * first. Untracked units, and any the layers do not cover, leave at `fallbackCost`. Returns what to
 * take from each layer, the total cost and the unit cost of the exit.
 */
export function consumeFifo(
  layers: OpenLayer[],
  qty: Amount,
  fallbackCost: Amount,
  untracked: Amount = ZERO,
): {
  takes: Array<{ layerId: bigint; qty: Prisma.Decimal }>;
  totalCost: Prisma.Decimal;
  unitCost: Prisma.Decimal;
} {
  const wanted = new Prisma.Decimal(qty);
  const takes: Array<{ layerId: bigint; qty: Prisma.Decimal }> = [];
  const fromUntracked = Prisma.Decimal.min(
    wanted,
    Prisma.Decimal.max(ZERO, new Prisma.Decimal(untracked)),
  );
  let left = wanted.minus(fromUntracked);
  let totalCost = fromUntracked.mul(fallbackCost);
  for (const layer of layers) {
    if (left.lte(0)) break;
    const take = Prisma.Decimal.min(left, layer.remainingQty);
    if (take.lte(0)) continue;
    takes.push({ layerId: layer.id, qty: take });
    totalCost = totalCost.plus(take.mul(layer.unitCostUsd));
    left = left.minus(take);
  }
  if (left.gt(0)) totalCost = totalCost.plus(left.mul(fallbackCost));
  const unitCost = wanted.gt(0)
    ? money(totalCost.div(wanted))
    : money(new Prisma.Decimal(fallbackCost));
  return { takes, totalCost: money(totalCost), unitCost };
}

/** Units on hand that no open layer covers. */
export function untrackedQty(
  layers: OpenLayer[],
  onHand: Amount,
): Prisma.Decimal {
  const layered = layers.reduce(
    (sum, layer) => sum.plus(layer.remainingQty),
    ZERO,
  );
  return Prisma.Decimal.max(ZERO, new Prisma.Decimal(onHand).minus(layered));
}

/**
 * Unit cost of the untracked units: the value the product cost gives to everything on hand, less the
 * value of the layers, spread over the untracked units. Never negative; the product cost when
 * nothing is untracked.
 */
export function impliedUntrackedCost(
  layers: OpenLayer[],
  onHand: Amount,
  productCost: Amount,
): Prisma.Decimal {
  const untracked = untrackedQty(layers, onHand);
  if (untracked.lte(0)) return money(new Prisma.Decimal(productCost));
  let layered = ZERO;
  let value = ZERO;
  for (const layer of layers) {
    layered = layered.plus(layer.remainingQty);
    value = value.plus(
      new Prisma.Decimal(layer.remainingQty).mul(layer.unitCostUsd),
    );
  }
  const total = new Prisma.Decimal(productCost).mul(layered.plus(untracked));
  return money(Prisma.Decimal.max(ZERO, total.minus(value).div(untracked)));
}

/**
 * FIFO product cost: the average of the open layers, plus the units on hand no layer covers at
 * `untrackedCost`. With nothing valued left, `untrackedCost` stays.
 */
export function remainingCost(
  layers: OpenLayer[],
  onHand: Amount,
  untrackedCost: Amount,
): Prisma.Decimal {
  let layered = ZERO;
  let value = ZERO;
  for (const layer of layers) {
    layered = layered.plus(layer.remainingQty);
    value = value.plus(
      new Prisma.Decimal(layer.remainingQty).mul(layer.unitCostUsd),
    );
  }
  const untracked = Prisma.Decimal.max(
    ZERO,
    new Prisma.Decimal(onHand).minus(layered),
  );
  const qty = layered.plus(untracked);
  if (qty.lte(0)) return money(new Prisma.Decimal(untrackedCost));
  return money(value.plus(untracked.mul(untrackedCost)).div(qty));
}
