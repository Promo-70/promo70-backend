import { vi } from 'vitest';
import type { AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import type { CountNotifier } from './count-notifier.js';
import { CountingService } from './counting.service.js';
import { InventoryService } from './inventory.service.js';
import { FakeCountingRepository } from './testing/fake-counting.repository.js';
import { FakeInventoryRepository } from './testing/fake-inventory.repository.js';
import { costingParameters } from './testing/costing-parameters.js';

const COUNTER = { userId: 5n, traceId: 't' };
const BOSS = { userId: 9n, traceId: 't' };
const ID = (n: number) =>
  `0190b3a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const code = (e: unknown) =>
  (e as { extensions?: { code?: string } }).extensions?.code;
const field = (e: unknown) =>
  (e as { extensions?: { details?: { field?: string } } }).extensions?.details
    ?.field;
const Q = (product: bigint, lot = '') => `${product}|1|${lot}|AVAILABLE`;

function setup() {
  const stock = new FakeInventoryRepository();
  stock.quants.set(Q(100n), '10');
  stock.quants.set(Q(101n), '4');
  const repo = new FakeCountingRepository(stock);
  const transactions = {
    run: async <T>(fn: (tx: Tx) => Promise<T>) => {
      const state = repo.snapshot();
      const quants = new Map(stock.quants);
      const pickings = stock.pickings.length;
      const layers = stock.layers.length;
      try {
        return await fn({} as Tx);
      } catch (error) {
        repo.restore(state);
        stock.quants = quants;
        stock.pickings.length = pickings;
        stock.layers.length = layers;
        throw error;
      }
    },
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  const notifier = {
    pendingApproval: vi.fn(() => Promise.resolve()),
  } satisfies CountNotifier;
  const service = new CountingService(
    repo,
    transactions,
    audit,
    new InventoryService(stock, costingParameters()),
    notifier,
  );
  return { service, repo, stock, audit, notifier };
}

const submitInput = (
  lines: Array<{ productId: bigint; countedQty: string; lotId?: bigint }>,
  n = 1,
) => ({ publicId: ID(n), locationId: 1n, lines });

describe('CountingService', () => {
  it('records system, counted and difference; with a difference it waits and notifies', async () => {
    const { service, repo, notifier, audit } = setup();
    const count = await service.submit(
      submitInput([
        { productId: 100n, countedQty: '8' },
        { productId: 101n, countedQty: '4' },
      ]),
      COUNTER,
    );
    expect(count.status).toBe('PENDING_APPROVAL');
    expect(
      count.lines.map((l) => [l.systemQty, l.countedQty, l.differenceQty]),
    ).toEqual([
      ['10.000', '8.000', '-2.000'],
      ['4.000', '4.000', '0.000'],
    ]);
    expect(notifier.pendingApproval).toHaveBeenCalledWith(
      expect.objectContaining({ publicId: ID(1), linesWithDifference: 1 }),
      expect.anything(),
    );
    // The notice is written in the count's own transaction (PL-18 RT-04).
    const auditTx = (audit.record.mock.calls[0] as unknown[])[2];
    expect((notifier.pendingApproval.mock.calls[0] as unknown[])[1]).toBe(
      auditTx,
    );
    expect(audit.record).toHaveBeenCalledWith(
      COUNTER,
      expect.objectContaining({
        action: 'CREATE',
        entityName: 'StockInventoryCount',
      }),
      expect.anything(),
    );
    // Repeating it returns the same count.
    await service.submit(
      submitInput([{ productId: 100n, countedQty: '1' }]),
      COUNTER,
    );
    expect(repo.counts).toHaveLength(1);
  });

  it('a count without differences is approved as it is recorded, stock unchanged', async () => {
    const { service, stock, notifier } = setup();
    const count = await service.submit(
      submitInput([{ productId: 100n, countedQty: '10' }]),
      COUNTER,
    );
    expect(count).toMatchObject({ status: 'APPROVED', reviewedBy: 5n });
    expect(notifier.pendingApproval).not.toHaveBeenCalled();
    expect(stock.pickings).toHaveLength(0);
  });

  it('a product never stocked at the location counts against 0', async () => {
    const { service, repo } = setup();
    repo.products.add(102n);
    const count = await service.submit(
      submitInput([{ productId: 102n, countedQty: '3' }]),
      COUNTER,
    );
    expect(count.lines[0]).toMatchObject({
      systemQty: '0.000',
      differenceQty: '3.000',
    });
  });

  it('validates location, products, lots and quantities', async () => {
    const { service, repo } = setup();
    const fail = (input: Parameters<CountingService['submit']>[0]) =>
      service.submit(input, COUNTER).catch((e) => [code(e), field(e)]);
    expect(await fail({ ...submitInput([]), publicId: null })).toEqual([
      'VAL-001',
      'publicId',
    ]);
    expect(
      await fail({
        ...submitInput([{ productId: 100n, countedQty: '1' }]),
        locationId: 2n,
      }),
    ).toEqual(['VAL-001', 'locationId']);
    expect(await fail(submitInput([]))).toEqual(['VAL-001', 'lines']);
    expect(
      await fail(submitInput([{ productId: 100n, countedQty: '-1' }])),
    ).toEqual(['VAL-001', 'lines.0.countedQty']);
    expect(
      await fail(submitInput([{ productId: 100n, countedQty: '1.2345' }])),
    ).toEqual(['VAL-001', 'lines.0.countedQty']);
    expect(
      await fail(
        submitInput([
          { productId: 100n, countedQty: '1' },
          { productId: 100n, countedQty: '2' },
        ]),
      ),
    ).toEqual(['VAL-001', 'lines.1.productId']);
    expect(
      await fail(submitInput([{ productId: 555n, countedQty: '1' }])),
    ).toEqual(['VAL-001', 'lines.0.productId']);
    expect(
      await fail(
        submitInput([{ productId: 101n, countedQty: '1', lotId: 70n }]),
      ),
    ).toEqual(['VAL-001', 'lines.0.lotId']);
    expect(repo.counts).toHaveLength(0);
  });

  it('a supervisor approves: stock takes the counted quantities, reason on the lines, audited', async () => {
    const { service, repo, stock, audit } = setup();
    repo.products.add(102n);
    await service.submit(
      submitInput([
        { productId: 100n, countedQty: '8' },
        { productId: 102n, countedQty: '2' },
      ]),
      COUNTER,
    );
    const approved = await service.approve(
      {
        publicId: ID(1),
        cause: 'Dos unidades rotas en el estante',
        reason: 'shrinkage_damage',
      },
      BOSS,
    );
    expect(approved).toMatchObject({
      status: 'APPROVED',
      reviewedBy: 9n,
      investigationCause: 'Dos unidades rotas en el estante',
    });
    expect(stock.quants.get(Q(100n))).toBe('8');
    expect(stock.quants.get(Q(102n))).toBe('2');
    const picking = stock.pickings.at(-1)!;
    expect(picking.pickingType).toBe('INVENTORY_ADJUSTMENT');
    expect(
      picking.moves.map((m) => [
        m.productId,
        m.sourceLocationId,
        m.destLocationId,
        m.doneQty,
      ]),
    ).toEqual([
      [100n, 1n, 981n, '2.000'],
      [102n, 981n, 1n, '2.000'],
    ]);
    // Only the surplus enters at cost.
    expect(stock.layers).toEqual([
      expect.objectContaining({ productId: 102n, qty: '2.000' }),
    ]);
    expect(repo.lineReasons.get(1n)).toBeDefined();
    expect(audit.record).toHaveBeenLastCalledWith(
      BOSS,
      expect.objectContaining({
        action: 'APPROVE',
        reason: 'Dos unidades rotas en el estante',
        oldValues: { status: 'PENDING_APPROVAL' },
        newValues: expect.objectContaining({
          status: 'APPROVED',
          adjustmentReason: 'SHRINKAGE_DAMAGE',
        }),
      }),
      expect.anything(),
    );
  });

  it('the counter cannot review their own count; a reviewed count is not reviewed again', async () => {
    const { service, stock } = setup();
    await service.submit(
      submitInput([{ productId: 100n, countedQty: '8' }]),
      COUNTER,
    );
    expect(
      code(
        await service
          .approve({ publicId: ID(1), cause: 'x' }, COUNTER)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
    expect(
      code(
        await service
          .reject({ publicId: ID(1), reason: 'x' }, COUNTER)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
    await service.reject({ publicId: ID(1), reason: 'Conteo mal hecho' }, BOSS);
    expect(
      code(
        await service
          .approve({ publicId: ID(1), cause: 'x' }, BOSS)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
    expect(stock.quants.get(Q(100n))).toBe('10');
  });

  it('a rejection keeps the stock and the count, with its reason, audited', async () => {
    const { service, stock, audit } = setup();
    await service.submit(
      submitInput([{ productId: 100n, countedQty: '8' }]),
      COUNTER,
    );
    const rejected = await service.reject(
      { publicId: ID(1), reason: 'Faltó contar el depósito' },
      BOSS,
    );
    expect(rejected).toMatchObject({
      status: 'REJECTED',
      reviewedBy: 9n,
      investigationCause: 'Faltó contar el depósito',
    });
    expect(stock.quants.get(Q(100n))).toBe('10');
    expect(stock.pickings).toHaveLength(0);
    expect(audit.record).toHaveBeenLastCalledWith(
      BOSS,
      expect.objectContaining({
        action: 'REJECT',
        reason: 'Faltó contar el depósito',
      }),
      expect.anything(),
    );
  });

  it('a cause or reason is required to review', async () => {
    const { service } = setup();
    await service.submit(
      submitInput([{ productId: 100n, countedQty: '8' }]),
      COUNTER,
    );
    expect(
      field(
        await service
          .approve({ publicId: ID(1), cause: ' ' }, BOSS)
          .catch((e) => e),
      ),
    ).toBe('cause');
    expect(
      field(await service.reject({ publicId: ID(1) }, BOSS).catch((e) => e)),
    ).toBe('reason');
    expect(
      field(
        await service
          .approve({ publicId: ID(1), cause: 'x', reason: 'THEFT' }, BOSS)
          .catch((e) => e),
      ),
    ).toBe('reason');
  });

  it('stock moved since the count: conflict, nothing adjusted', async () => {
    const { service, stock, repo } = setup();
    await service.submit(
      submitInput([{ productId: 100n, countedQty: '8' }]),
      COUNTER,
    );
    stock.quants.set(Q(100n), '9'); // a sale left meanwhile
    expect(
      code(
        await service
          .approve({ publicId: ID(1), cause: 'x' }, BOSS)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
    expect(repo.counts[0].status).toBe('PENDING_APPROVAL');
    expect(stock.pickings).toHaveLength(0);
  });

  it('a shortage cannot take reserved units: conflict and rollback', async () => {
    const { service, stock, repo } = setup();
    stock.reserved.set(Q(100n), '9');
    await service.submit(
      submitInput([
        { productId: 101n, countedQty: '6' },
        { productId: 100n, countedQty: '8' },
      ]),
      COUNTER,
    );
    expect(
      code(
        await service
          .approve({ publicId: ID(1), cause: 'x' }, BOSS)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
    expect(stock.quants.get(Q(101n))).toBe('4');
    expect(repo.counts[0].status).toBe('PENDING_APPROVAL');
  });

  it('a failure half-way (audit) rolls the adjustment back', async () => {
    const { service, stock, repo, audit } = setup();
    await service.submit(
      submitInput([{ productId: 100n, countedQty: '8' }]),
      COUNTER,
    );
    audit.record.mockImplementationOnce(() =>
      Promise.reject(new Error('audit down')),
    );
    await expect(
      service.approve({ publicId: ID(1), cause: 'x' }, BOSS),
    ).rejects.toThrow('audit down');
    expect(stock.quants.get(Q(100n))).toBe('10');
    expect(repo.counts[0].status).toBe('PENDING_APPROVAL');
  });

  it('lists newest first by status', async () => {
    const { service } = setup();
    await service.submit(
      submitInput([{ productId: 100n, countedQty: '8' }], 1),
      COUNTER,
    );
    await service.submit(
      submitInput([{ productId: 100n, countedQty: '10' }], 2),
      COUNTER,
    );
    expect(
      (await service.list({ status: 'PENDING_APPROVAL' })).map(
        (c) => c.publicId,
      ),
    ).toEqual([ID(1)]);
    expect((await service.list({})).map((c) => c.publicId)).toEqual([
      ID(2),
      ID(1),
    ]);
    expect(await service.count({ status: 'APPROVED' })).toBe(1);
    expect(code(await service.one('nope').catch((e) => e))).toBe('NOT_FOUND');
  });
});
