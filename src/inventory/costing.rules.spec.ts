import { describe, expect, it } from 'vitest';
import {
  consumeFifo,
  impliedUntrackedCost,
  type OpenLayer,
  remainingCost,
  untrackedQty,
  weightedAverage,
} from './costing.rules.js';

const layer = (id: number, qty: string, cost: string): OpenLayer => ({
  id: BigInt(id),
  remainingQty: qty,
  unitCostUsd: cost,
});

describe('weightedAverage', () => {
  it('weighs what was on hand against what came in', () => {
    expect(
      weightedAverage({
        onHandBefore: '10',
        currentCost: '4.00',
        qty: '10',
        unitCost: '6.00',
      }).toFixed(2),
    ).toBe('5.00');
    expect(
      weightedAverage({
        onHandBefore: '3',
        currentCost: '10.00',
        qty: '1',
        unitCost: '11.00',
      }).toFixed(2),
    ).toBe('10.25');
  });

  it('rounds half up to 2 decimals', () => {
    // (2 × 1.00 + 1 × 2.00) / 3 = 1.3333…
    expect(
      weightedAverage({
        onHandBefore: '2',
        currentCost: '1.00',
        qty: '1',
        unitCost: '2.00',
      }).toFixed(2),
    ).toBe('1.33');
  });

  it('takes the entry cost with no stock before, or a negative one', () => {
    expect(
      weightedAverage({
        onHandBefore: '0',
        currentCost: '9.99',
        qty: '5',
        unitCost: '4.50',
      }).toFixed(2),
    ).toBe('4.50');
    expect(
      weightedAverage({
        onHandBefore: '-2',
        currentCost: '9.99',
        qty: '5',
        unitCost: '4.50',
      }).toFixed(2),
    ).toBe('4.50');
  });
});

describe('consumeFifo', () => {
  const layers = [layer(1, '10', '4.00'), layer(2, '10', '6.00')];

  it('takes the oldest layers first and costs the exit with them', () => {
    const out = consumeFifo(layers, '15', '5.00');
    expect(out.takes.map((t) => [t.layerId, t.qty.toString()])).toEqual([
      [1n, '10'],
      [2n, '5'],
    ]);
    expect(out.totalCost.toFixed(2)).toBe('70.00');
    expect(out.unitCost.toFixed(2)).toBe('4.67');
  });

  it('takes untracked units first, at the fallback cost', () => {
    const out = consumeFifo(layers, '7', '3.00', '5');
    expect(out.takes.map((t) => [t.layerId, t.qty.toString()])).toEqual([
      [1n, '2'],
    ]);
    // 5 × 3.00 + 2 × 4.00 = 23.00
    expect(out.totalCost.toFixed(2)).toBe('23.00');
    expect(out.unitCost.toFixed(2)).toBe('3.29');
  });

  it('values what the layers do not cover at the fallback cost', () => {
    const out = consumeFifo([layer(1, '2', '4.00')], '4', '5.00');
    expect(out.totalCost.toFixed(2)).toBe('18.00');
    expect(out.unitCost.toFixed(2)).toBe('4.50');
  });

  it('skips empty layers', () => {
    const out = consumeFifo(
      [layer(1, '0', '1.00'), layer(2, '3', '2.00')],
      '1',
      '9.00',
    );
    expect(out.takes.map((t) => t.layerId)).toEqual([2n]);
    expect(out.unitCost.toFixed(2)).toBe('2.00');
  });
});

describe('remainingCost and untrackedQty', () => {
  it('averages the open layers', () => {
    expect(
      remainingCost(
        [layer(1, '5', '4.00'), layer(2, '5', '6.00')],
        '10',
        '1.00',
      ).toFixed(2),
    ).toBe('5.00');
  });

  it('adds units no layer covers at the current cost', () => {
    expect(untrackedQty([layer(1, '5', '5.00')], '10').toString()).toBe('5');
    expect(
      remainingCost([layer(1, '5', '5.00')], '10', '3.00').toFixed(2),
    ).toBe('4.00');
  });

  it('keeps the current cost with nothing valued left', () => {
    expect(remainingCost([], '0', '7.25').toFixed(2)).toBe('7.25');
    expect(untrackedQty([layer(1, '5', '5.00')], '2').toString()).toBe('0');
  });
});

describe('impliedUntrackedCost', () => {
  it('is what the product cost leaves for the untracked units once the layers are out', () => {
    // 10 on hand at 4.00 = 40.00; the layer holds 5 × 5.00 = 25.00; 5 untracked hold 15.00
    expect(
      impliedUntrackedCost([layer(1, '5', '5.00')], '10', '4.00').toFixed(2),
    ).toBe('3.00');
  });

  it('is the product cost when every unit has a layer, and never negative', () => {
    expect(
      impliedUntrackedCost([layer(1, '5', '5.00')], '5', '4.00').toFixed(2),
    ).toBe('4.00');
    expect(
      impliedUntrackedCost([layer(1, '5', '9.00')], '6', '1.00').toFixed(2),
    ).toBe('0.00');
  });
});
