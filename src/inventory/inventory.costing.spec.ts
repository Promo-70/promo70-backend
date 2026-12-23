import { describe, expect, it } from 'vitest';
import type { Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import { InventoryService } from './inventory.service.js';
import { costingParameters } from './testing/costing-parameters.js';
import { FakeInventoryRepository } from './testing/fake-inventory.repository.js';

const tx = {} as Tx;
const P = 100n;
const D = (v: string) => new Prisma.Decimal(v);

function setup(method: 'AVERAGE' | 'FIFO' = 'AVERAGE') {
  const repo = new FakeInventoryRepository();
  const parameters = costingParameters(method);
  const inventory = new InventoryService(repo, parameters);
  let moveId = 0n;
  /** Receives qty at a unit cost, as a purchase receipt does: units on hand, then their cost. */
  const buy = async (qty: string, unitCostUsd: string) => {
    await inventory.receive(tx, [
      {
        productId: P,
        locationId: 1n,
        lotId: null,
        condition: 'AVAILABLE',
        qty: D(qty),
      },
    ]);
    await inventory.costIn(tx, [
      { productId: P, stockMoveId: ++moveId, qty: D(qty), unitCostUsd },
    ]);
  };
  /** A count difference at location 1; returns the unit cost of its move. */
  const count = async (difference: string) => {
    await inventory.adjust(tx, {
      locationId: 1n,
      warehouseId: 1n,
      pickingNumber: `AJU-${++moveId}`,
      reason: 'COUNT_DIFF',
      userId: 1n,
      lines: [{ productId: P, lotId: null, difference: D(difference) }],
    });
    return repo.pickings.at(-1)!.moves[0].unitCostUsd;
  };
  const cost = () => repo.costs.get(P) ?? '0.00';
  /** Units left in each layer, as numbers. */
  const left = () => repo.layerRemaining.map(Number);
  return { repo, parameters, inventory, buy, count, cost, left };
}

describe('InventoryService costing (COSTING_METHOD)', () => {
  it('AVERAGE: a receipt moves the cost to the weighted average; an exit leaves at it', async () => {
    const { buy, count, cost, left } = setup('AVERAGE');
    await buy('10', '4.00');
    expect(cost()).toBe('4.00');
    await buy('10', '6.00');
    expect(cost()).toBe('5.00');

    expect(await count('-5')).toBe('5.00');
    expect(cost()).toBe('5.00');
    // Layers are consumed oldest first anyway, ready for a switch to FIFO.
    expect(left()).toEqual([5, 10]);
  });

  it('FIFO: an exit leaves at the cost of the oldest layers; the cost is what remains', async () => {
    const { buy, count, cost, left } = setup('FIFO');
    await buy('10', '4.00');
    await buy('10', '6.00');
    expect(cost()).toBe('5.00');

    expect(await count('-15')).toBe('4.67');
    expect(left()).toEqual([0, 5]);
    expect(cost()).toBe('6.00');
  });

  it('stock without layers is the oldest: it leaves first at the product cost', async () => {
    const { repo, buy, count, cost, left } = setup('FIFO');
    repo.quants.set(`${P}|1||AVAILABLE`, '5');
    repo.costs.set(P, '3.00');
    await buy('5', '5.00');
    expect(cost()).toBe('4.00');

    expect(await count('-5')).toBe('3.00');
    expect(left()).toEqual([5]);
    expect(cost()).toBe('5.00');
  });

  it('AVERAGE counts stock without layers in the average', async () => {
    const { repo, buy, cost } = setup('AVERAGE');
    repo.quants.set(`${P}|1||AVAILABLE`, '5');
    repo.costs.set(P, '3.00');
    await buy('5', '5.00');
    expect(cost()).toBe('4.00');
  });

  it('switching from AVERAGE to FIFO costs the next exit with the layers left', async () => {
    const { parameters, buy, count, cost } = setup('AVERAGE');
    await buy('10', '4.00');
    await buy('10', '6.00');
    expect(await count('-10')).toBe('5.00');

    parameters.use('FIFO');
    expect(await count('-4')).toBe('6.00');
    expect(cost()).toBe('6.00');
  });

  it('a count surplus enters at the product cost and opens a layer', async () => {
    const { repo, buy, count, cost } = setup('AVERAGE');
    await buy('10', '4.00');
    expect(await count('2')).toBe('4.00');
    expect(repo.layers.at(-1)).toMatchObject({
      qty: '2.000',
      unitCostUsd: '4.00',
    });
    expect(cost()).toBe('4.00');
  });

  it('a count with a surplus and a shortage of one product costs the shortage with the layers only', async () => {
    const { repo, inventory, buy, cost, left } = setup('FIFO');
    await buy('10', '4.00');
    await inventory.receive(tx, [
      {
        productId: P,
        locationId: 1n,
        lotId: 70n,
        condition: 'AVAILABLE',
        qty: D('10'),
      },
    ]);
    await inventory.costIn(tx, [
      { productId: P, stockMoveId: 50n, qty: D('10'), unitCostUsd: '6.00' },
    ]);
    expect(cost()).toBe('5.00');

    await inventory.adjust(tx, {
      locationId: 1n,
      warehouseId: 1n,
      pickingNumber: 'AJU-MIX',
      reason: 'COUNT_DIFF',
      userId: 1n,
      lines: [
        { productId: P, lotId: null, difference: D('2') },
        { productId: P, lotId: 70n, difference: D('-5') },
      ],
    });
    const [surplus, shortage] = repo.pickings.at(-1)!.moves;
    expect(surplus.unitCostUsd).toBe('5.00');
    // The 2 surplus units are not stock without a layer: the shortage takes the oldest layer.
    expect(shortage.unitCostUsd).toBe('4.00');
    expect(left()).toEqual([5, 10, 2]);
    // (5 × 4.00 + 10 × 6.00 + 2 × 5.00) / 17
    expect(cost()).toBe('5.29');
  });

  it('damaged or custody units carry no cost', async () => {
    const { repo, cost } = setup('AVERAGE');
    const inventory = new InventoryService(repo, costingParameters());
    await inventory.costIn(tx, [
      { productId: P, stockMoveId: 1n, qty: D('0'), unitCostUsd: '9.00' },
    ]);
    expect(repo.layers).toHaveLength(0);
    expect(cost()).toBe('0.00');
  });
});
