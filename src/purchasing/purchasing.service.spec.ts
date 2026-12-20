import type { GraphQLError } from 'graphql';
import type { AuditActor, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import type { RateService } from '../pricing/rate.service.js';
import type { PurchaseNotifier } from './purchase-notifier.js';
import { PurchasingService } from './purchasing.service.js';
import { FakePurchasingRepository } from './testing/fake-purchasing.repository.js';

const ACTOR: AuditActor = { userId: 7n, traceId: 'trace-1' };
const PUBLIC_ID = '01900000-0000-7000-8000-000000000001';

function setup() {
  const repo = new FakePurchasingRepository();
  const tx = {} as Tx;
  const transactions = {
    run: vi.fn(<T>(fn: (t: Tx) => Promise<T>) => fn(tx)),
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  const rates = {
    current: vi.fn(() =>
      Promise.resolve({ id: 3n, rateValue: new Prisma.Decimal('40.5') }),
    ),
  };
  const notifier = {
    approvalPending: vi.fn(() => Promise.resolve()),
    decided: vi.fn(() => Promise.resolve()),
  } satisfies PurchaseNotifier;
  const service = new PurchasingService(
    repo,
    transactions,
    audit,
    rates as unknown as RateService,
    notifier,
  );
  return { repo, audit, rates, notifier, service };
}

const order = (over: object = {}) => ({
  supplierId: 10n,
  currencyId: 1n,
  justification: 'Bajo el punto de pedido',
  lines: [
    { productId: 1n, orderedQty: '10', unitCostUsd: '2.50' },
    { productId: 2n, orderedQty: '3', unitCostUsd: '1.15' },
  ],
  ...over,
});
const codeOf = async (promise: Promise<unknown>) =>
  ((await promise.catch((e: unknown) => e)) as GraphQLError).extensions;

describe('PurchasingService.issue', () => {
  it('a valid order is PENDING_APPROVAL with exact totals, audited, and the approvers are told', async () => {
    const { service, repo, audit, notifier } = setup();
    const po = await service.issue(order(), ACTOR);
    expect(po).toMatchObject({
      status: 'PENDING_APPROVAL',
      orderNumber: 'OC-000001',
      createdBy: 7n,
      rateId: null,
    });
    expect(po.totalUsd.toFixed(2)).toBe('28.45'); // 25.00 + 3.45
    expect(repo.purchases[0].lines).toEqual([
      {
        productId: 1n,
        orderedQty: '10.000',
        unitCostUsd: '2.50',
        subtotalUsd: '25.00',
      },
      {
        productId: 2n,
        orderedQty: '3.000',
        unitCostUsd: '1.15',
        subtotalUsd: '3.45',
      },
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      expect.objectContaining({ action: 'CREATE', entityName: 'Purchase' }),
      expect.anything(),
    );
    expect(notifier.approvalPending).toHaveBeenCalledWith(po);
  });

  it('an order in bolivars stores the rate in force', async () => {
    const { service } = setup();
    const po = await service.issue(order({ currencyId: 2n }), ACTOR);
    expect(po.rateId).toBe(3n);
    expect(po.exchangeRateValue.toString()).toBe('40.5');
  });

  it('the same publicId returns the same order; with other data it is CONFLICT', async () => {
    const { service, repo, notifier } = setup();
    const first = await service.issue(order({ publicId: PUBLIC_ID }), ACTOR);
    const again = await service.issue(order({ publicId: PUBLIC_ID }), ACTOR);
    expect(again.id).toBe(first.id);
    expect(repo.purchases).toHaveLength(1);
    expect(notifier.approvalPending).toHaveBeenCalledTimes(1);
    expect(
      (
        await codeOf(
          service.issue(
            order({
              publicId: PUBLIC_ID,
              supplierId: 10n,
              lines: [{ productId: 1n, orderedQty: '1', unitCostUsd: '1' }],
            }),
            ACTOR,
          ),
        )
      ).code,
    ).toBe('CONFLICT');
  });

  it('missing supplier or lines, quantity 0: VAL-001 naming the field, nothing written', async () => {
    const { service, repo } = setup();
    expect(
      await codeOf(service.issue(order({ supplierId: null }), ACTOR)),
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'supplierId', reason: 'REQUIRED' },
    });
    expect(
      await codeOf(service.issue(order({ lines: [] }), ACTOR)),
    ).toMatchObject({ details: { field: 'lines', reason: 'REQUIRED' } });
    expect(
      await codeOf(
        service.issue(
          order({
            lines: [{ productId: 1n, orderedQty: '0', unitCostUsd: '1' }],
          }),
          ACTOR,
        ),
      ),
    ).toMatchObject({ details: { field: 'orderedQty', reason: 'INVALID' } });
    expect(repo.purchases).toHaveLength(0);
  });

  it('a partner that is not an active supplier, or an inactive product, is rejected', async () => {
    const { service, repo } = setup();
    repo.suppliers.push(
      { id: 11n, partnerType: 'CUSTOMER', isActive: true },
      { id: 12n, partnerType: 'SUPPLIER', isActive: false },
    );
    for (const supplierId of [11n, 12n, 99n]) {
      expect(
        await codeOf(service.issue(order({ supplierId }), ACTOR)),
      ).toMatchObject({ details: { field: 'supplierId' } });
    }
    expect(
      await codeOf(
        service.issue(
          order({
            lines: [{ productId: 5n, orderedQty: '1', unitCostUsd: '1' }],
          }),
          ACTOR,
        ),
      ),
    ).toMatchObject({ details: { field: 'productId' } });
    expect(repo.purchases).toHaveLength(0);
  });

  it('a failing notification does not undo the order', async () => {
    const { service, repo, notifier } = setup();
    notifier.approvalPending.mockRejectedValueOnce(new Error('down'));
    await expect(service.issue(order(), ACTOR)).resolves.toMatchObject({
      status: 'PENDING_APPROVAL',
    });
    expect(repo.purchases).toHaveLength(1);
  });
});

describe('PurchasingService.suggestions', () => {
  it('lists only parts below the reorder point, with the quantity to order', async () => {
    const { service, repo } = setup();
    const base = {
      productId: 1n,
      productPublicId: 'p-1',
      productName: 'Filtro',
      internalSku: 'F-1',
      warehouseId: 1n,
      preferredSupplierId: 10n,
      minQty: '10',
      maxQty: '50',
      rotationIndex: '0.8',
    };
    repo.rules = [
      { ...base, ruleId: 1n, available: '4', pending: '6' },
      {
        ...base,
        ruleId: 2n,
        productPublicId: 'p-2',
        available: '30',
        pending: '0',
      },
      {
        ...base,
        ruleId: 3n,
        productPublicId: 'p-3',
        warehouseId: 2n,
        available: '0',
        pending: '0',
      },
    ];
    const all = await service.suggestions();
    expect(all.map((s) => [s.productId, s.suggestedQty])).toEqual([
      ['p-1', '40'],
      ['p-3', '50'],
    ]);
    expect(all[0]).toMatchObject({
      available: '4',
      pending: '6',
      rotationIndex: '0.8',
    });
    expect((await service.suggestions(2n)).map((s) => s.productId)).toEqual([
      'p-3',
    ]);
  });
});
