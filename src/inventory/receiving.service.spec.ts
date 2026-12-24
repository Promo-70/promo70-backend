import type { GraphQLError } from 'graphql';
import type { AuditActor, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { InventoryService } from './inventory.service.js';
import { ReceivingService } from './receiving.service.js';
import { FakeInventoryRepository } from './testing/fake-inventory.repository.js';
import { costingParameters } from './testing/costing-parameters.js';

const ACTOR: AuditActor = { userId: 7n, traceId: 'trace-1' };
const PICK_ID = '01900000-0000-7000-8000-0000000000a1';

function setup() {
  const repo = new FakeInventoryRepository();
  // Rolls the fake back when the work fails, like a database transaction.
  const transactions = {
    run: vi.fn(async <T>(fn: (t: Tx) => Promise<T>) => {
      const snapshot = structuredClone({
        purchases: repo.purchases,
        claims: repo.claims,
        pickings: repo.pickings,
        quants: repo.quants,
        layers: repo.layers,
        products: repo.products,
      });
      try {
        return await fn({} as Tx);
      } catch (error) {
        Object.assign(repo, snapshot);
        throw error;
      }
    }),
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  const service = new ReceivingService(
    repo,
    transactions,
    audit,
    new InventoryService(repo, costingParameters()),
  );
  return { repo, audit, service };
}

const extensionsOf = async (promise: Promise<unknown>) =>
  ((await promise.catch((e: unknown) => e)) as GraphQLError).extensions;
const purchase = (over: object = {}) => ({
  purchaseId: 'po-1',
  destLocationId: 1n,
  lines: [
    { productId: 100n, doneQty: '10' },
    { productId: 200n, doneQty: '5' },
  ],
  ...over,
});

describe('ReceivingService.receivePurchase', () => {
  it('a complete receipt adds sellable stock, sets RECEIVED, creates cost layers and is audited', async () => {
    const { service, repo, audit } = setup();
    const { picking, differences } = await service.receivePurchase(
      purchase(),
      ACTOR,
    );
    expect(picking).toMatchObject({
      pickingType: 'INCOMING_PURCHASE',
      status: 'COMPLETED',
      pickingNumber: 'REC-000001',
      purchaseId: 1n,
      sourceLocationId: 901n,
    });
    expect(differences.every((d) => d.shortageQty === '0')).toBe(true);
    expect(repo.purchases[0].status).toBe('RECEIVED');
    expect(repo.purchases[0].lines.map((l) => l.receivedQty)).toEqual([
      '10',
      '5',
    ]);
    expect(repo.products.get(100n)).toEqual({
      available: '10',
      inCustody: '0',
      damaged: '0',
    });
    expect(repo.layers).toEqual([
      {
        productId: 100n,
        stockMoveId: 100n,
        qty: '10.000',
        unitCostUsd: '4.50',
      },
      { productId: 200n, stockMoveId: 101n, qty: '5.000', unitCostUsd: '9.00' },
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      expect.objectContaining({
        action: 'CREATE',
        entityName: 'StockPicking',
        entityPublicId: picking.publicId,
      }),
      expect.anything(),
    );
  });

  it('a partial receipt shows the shortage and leaves PARTIALLY_RECEIVED; the rest completes it', async () => {
    const { service, repo } = setup();
    const first = await service.receivePurchase(
      purchase({ lines: [{ productId: 100n, doneQty: '4' }] }),
      ACTOR,
    );
    expect(first.differences.map((d) => d.shortageQty)).toEqual(['6', '5']);
    expect(repo.purchases[0].status).toBe('PARTIALLY_RECEIVED');
    await service.receivePurchase(
      purchase({
        lines: [
          { productId: 100n, doneQty: '6' },
          { productId: 200n, doneQty: '5' },
        ],
      }),
      ACTOR,
    );
    expect(repo.purchases[0].status).toBe('RECEIVED');
  });

  it('damaged units go to a damaged location and are not sellable; no cost layer for them', async () => {
    const { service, repo } = setup();
    await service.receivePurchase(
      purchase({
        lines: [
          { productId: 100n, doneQty: '8' },
          {
            productId: 100n,
            doneQty: '2',
            condition: 'DAMAGED',
            locationId: 2n,
          },
        ],
      }),
      ACTOR,
    );
    expect(repo.products.get(100n)).toEqual({
      available: '8',
      inCustody: '0',
      damaged: '2',
    });
    expect(repo.layers).toEqual([
      { productId: 100n, stockMoveId: 100n, qty: '8.000', unitCostUsd: '4.50' },
    ]);
    expect(repo.pickings[0].moves[0]).toMatchObject({
      expectedQty: '10.000',
      doneQty: '10.000',
    });
    expect(
      repo.pickings[0].moves[0].lines.map((l) => [l.condition, l.qty]),
    ).toEqual([
      ['AVAILABLE', '8.000'],
      ['DAMAGED', '2.000'],
    ]);
  });

  it('a location that does not fit the condition, or in another warehouse, is rejected', async () => {
    const { service, repo } = setup();
    for (const lines of [
      [{ productId: 100n, doneQty: '1', condition: 'DAMAGED' }],
      [{ productId: 100n, doneQty: '1', locationId: 3n }],
      [
        { productId: 100n, doneQty: '1' },
        { productId: 200n, doneQty: '1', locationId: 9n },
      ],
      [{ productId: 100n, doneQty: '1', locationId: 404n }],
    ]) {
      expect(
        await extensionsOf(service.receivePurchase(purchase({ lines }), ACTOR)),
      ).toMatchObject({
        code: 'VAL-001',
        details: { field: 'destLocationId' },
      });
    }
    expect(repo.pickings).toHaveLength(0);
  });

  it('without the order it is rejected; an order not approved is CONFLICT; unknown order NOT_FOUND', async () => {
    const { service, repo } = setup();
    expect(
      await extensionsOf(
        service.receivePurchase(purchase({ purchaseId: null }), ACTOR),
      ),
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'purchaseId', reason: 'REQUIRED' },
    });
    expect(
      (
        await extensionsOf(
          service.receivePurchase(purchase({ purchaseId: 'nope' }), ACTOR),
        )
      ).code,
    ).toBe('NOT_FOUND');
    for (const status of [
      'PENDING_APPROVAL',
      'REJECTED',
      'RECEIVED',
      'CANCELLED',
    ]) {
      repo.purchases[0].status = status;
      expect(
        (await extensionsOf(service.receivePurchase(purchase(), ACTOR))).code,
      ).toBe('CONFLICT');
    }
    expect(repo.quants.size).toBe(0);
  });

  it('more than pending, a product not in the order, or a lot of another product is rejected', async () => {
    const { service, repo } = setup();
    expect(
      await extensionsOf(
        service.receivePurchase(
          purchase({ lines: [{ productId: 100n, doneQty: '10.001' }] }),
          ACTOR,
        ),
      ),
    ).toMatchObject({ details: { field: 'doneQty' } });
    expect(
      await extensionsOf(
        service.receivePurchase(
          purchase({ lines: [{ productId: 300n, doneQty: '1' }] }),
          ACTOR,
        ),
      ),
    ).toMatchObject({ details: { field: 'productId' } });
    expect(
      await extensionsOf(
        service.receivePurchase(
          purchase({ lines: [{ productId: 200n, doneQty: '1', lotId: 70n }] }),
          ACTOR,
        ),
      ),
    ).toMatchObject({ details: { field: 'lotId' } });
    expect(repo.pickings).toHaveLength(0);
  });

  it('a retry with the same publicId adds stock once and returns the same receipt and differences', async () => {
    const { service, repo } = setup();
    const input = purchase({
      publicId: PICK_ID,
      lines: [{ productId: 100n, doneQty: '4' }],
    });
    const first = await service.receivePurchase(input, ACTOR);
    const again = await service.receivePurchase(input, ACTOR);
    expect(again.picking.id).toBe(first.picking.id);
    expect(again.differences).toEqual(first.differences);
    expect(repo.pickings).toHaveLength(1);
    expect(repo.products.get(100n)?.available).toBe('4');
  });

  it('a failure halfway keeps nothing', async () => {
    const { service, repo } = setup();
    repo.failOnQuant = true;
    await expect(service.receivePurchase(purchase(), ACTOR)).rejects.toThrow(
      'quant failed',
    );
    expect(repo.pickings).toHaveLength(0);
    expect(repo.purchases[0]).toMatchObject({ status: 'APPROVED' });
    expect(repo.purchases[0].lines.map((l) => l.receivedQty)).toEqual([
      '0',
      '0',
    ]);
  });
});

describe('ReceivingService.receiveReturn', () => {
  const ret = (over: object = {}) => ({
    warrantyClaimId: 'claim-1',
    destLocationId: 3n,
    lines: [{ productId: 100n, doneQty: '1' }],
    ...over,
  });

  it('returned units stay in custody, not sellable, against the claim', async () => {
    const { service, repo } = setup();
    const picking = await service.receiveReturn(ret(), ACTOR);
    expect(picking).toMatchObject({
      pickingType: 'INCOMING_RETURN',
      pickingNumber: 'DEV-000001',
      warrantyClaimId: 5n,
      sourceLocationId: 951n,
    });
    expect(repo.products.get(100n)).toEqual({
      available: '0',
      inCustody: '1',
      damaged: '0',
    });
    expect(repo.layers).toHaveLength(0);
  });

  it('can be recorded as damaged, never as available; never more than claimed', async () => {
    const { service, repo } = setup();
    await service.receiveReturn(
      ret({
        destLocationId: 2n,
        lines: [{ productId: 100n, doneQty: '1', condition: 'DAMAGED' }],
      }),
      ACTOR,
    );
    expect(repo.products.get(100n)?.damaged).toBe('1');
    expect(
      await extensionsOf(
        service.receiveReturn(
          ret({
            destLocationId: 1n,
            lines: [{ productId: 100n, doneQty: '1', condition: 'AVAILABLE' }],
          }),
          ACTOR,
        ),
      ),
    ).toMatchObject({ details: { field: 'condition' } });
    expect(
      await extensionsOf(
        service.receiveReturn(
          ret({ lines: [{ productId: 100n, doneQty: '1.5' }] }),
          ACTOR,
        ),
      ),
    ).toMatchObject({ details: { field: 'doneQty' } });
    expect(
      await extensionsOf(
        service.receiveReturn(
          ret({ lines: [{ productId: 200n, doneQty: '1' }] }),
          ACTOR,
        ),
      ),
    ).toMatchObject({ details: { field: 'productId' } });
  });

  it('moves the claim to IN_CUSTODY once every claimed unit is back, whichever receipt completes it', async () => {
    const { service, repo, audit } = setup();
    // 1 of 2 claimed units: the claim waits for the rest.
    await service.receiveReturn(ret(), ACTOR);
    expect(repo.claims[0].status).toBe('UNDER_REVIEW');
    expect(audit.record).not.toHaveBeenCalledWith(
      ACTOR,
      expect.objectContaining({ entityName: 'WarrantyClaim' }),
      expect.anything(),
    );
    // The second unit (received as damaged) completes it: IN_CUSTODY, audited.
    await service.receiveReturn(
      ret({
        publicId: PICK_ID,
        destLocationId: 2n,
        lines: [{ productId: 100n, doneQty: '1', condition: 'DAMAGED' }],
      }),
      ACTOR,
    );
    expect(repo.claims[0].status).toBe('IN_CUSTODY');
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      expect.objectContaining({
        action: 'UPDATE',
        entityName: 'WarrantyClaim',
        oldValues: { status: 'UNDER_REVIEW' },
        newValues: { status: 'IN_CUSTODY', returnedQty: '2' },
      }),
      expect.anything(),
    );
    // A retry of the same receipt changes nothing and audits nothing more.
    const calls = audit.record.mock.calls.length;
    await service.receiveReturn(
      ret({
        publicId: PICK_ID,
        destLocationId: 2n,
        lines: [{ productId: 100n, doneQty: '1', condition: 'DAMAGED' }],
      }),
      ACTOR,
    );
    expect(repo.claims[0].status).toBe('IN_CUSTODY');
    expect(audit.record.mock.calls.length).toBe(calls);
  });

  it('without the claim it is rejected; a closed claim is CONFLICT', async () => {
    const { service, repo } = setup();
    expect(
      await extensionsOf(
        service.receiveReturn(ret({ warrantyClaimId: null }), ACTOR),
      ),
    ).toMatchObject({
      details: { field: 'warrantyClaimId', reason: 'REQUIRED' },
    });
    repo.claims[0].status = 'RESOLVED';
    expect((await extensionsOf(service.receiveReturn(ret(), ACTOR))).code).toBe(
      'CONFLICT',
    );
  });
});
