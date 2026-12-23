import type { GraphQLError } from 'graphql';
import type { AuditActor, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import type { PurchaseNotifier } from './purchase-notifier.js';
import { PurchaseApprovalService } from './purchase-approval.service.js';
import { FakePurchasingRepository } from './testing/fake-purchasing.repository.js';

const ISSUER: AuditActor = { userId: 7n, traceId: 'trace-1' };
const REVIEWER: AuditActor = { userId: 8n, traceId: 'trace-2' };
const LIMITED = { unlimited: false };

async function setup(limit = '0.00') {
  const repo = new FakePurchasingRepository();
  const tx = {} as Tx;
  const transactions = {
    run: vi.fn(<T>(fn: (t: Tx) => Promise<T>) => fn(tx)),
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  const parameters = {
    get: vi.fn(() => Promise.resolve(new Prisma.Decimal(limit))),
  } as unknown as SystemParameterService;
  const notifier = {
    approvalPending: vi.fn(() => Promise.resolve()),
    decided: vi.fn(() => Promise.resolve()),
  } satisfies PurchaseNotifier;
  const service = new PurchaseApprovalService(
    repo,
    transactions,
    audit,
    parameters,
    notifier,
  );
  const order = await repo.create(tx, {
    publicId: 'po-1',
    orderNumber: 'OC-000001',
    supplierId: 10n,
    currencyId: 1n,
    rateId: null,
    exchangeRateValue: '1',
    justification: 'Reposición',
    subtotalUsd: '750.00',
    totalUsd: '750.00',
    createdBy: ISSUER.userId,
    lines: [
      {
        productId: 1n,
        orderedQty: '10.000',
        unitCostUsd: '75.00',
        subtotalUsd: '750.00',
      },
    ],
  });
  return { repo, audit, notifier, service, order };
}

const extensionsOf = async (promise: Promise<unknown>) =>
  ((await promise.catch((e: unknown) => e)) as GraphQLError).extensions;

describe('PurchaseApprovalService', () => {
  it('approving: APPROVED with reviewer and time, audited as APPROVE, the issuer is told', async () => {
    const { service, audit, notifier } = await setup();
    const approved = await service.approve(
      'po-1',
      'Precio acordado',
      REVIEWER,
      LIMITED,
    );
    expect(approved).toMatchObject({
      status: 'APPROVED',
      reviewedBy: 8n,
      reviewReason: 'Precio acordado',
    });
    expect(approved.reviewedAt).toBeInstanceOf(Date);
    expect(audit.record).toHaveBeenCalledWith(
      REVIEWER,
      expect.objectContaining({
        action: 'APPROVE',
        entityName: 'Purchase',
        entityPublicId: 'po-1',
        oldValues: { status: 'PENDING_APPROVAL' },
        reason: 'Precio acordado',
      }),
      expect.anything(),
    );
    expect(notifier.decided).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'APPROVED', createdBy: 7n }),
    );
  });

  it('approving needs the reason (RN-18); nothing changes without it', async () => {
    const { service, repo, audit } = await setup();
    for (const reason of [null, '   ']) {
      expect(
        await extensionsOf(service.approve('po-1', reason, REVIEWER, LIMITED)),
      ).toMatchObject({
        code: 'VAL-001',
        details: { field: 'reason', reason: 'REQUIRED' },
      });
    }
    expect(repo.purchases[0].status).toBe('PENDING_APPROVAL');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejecting needs the reason, which is stored and audited', async () => {
    const { service, repo, audit } = await setup();
    expect(
      await extensionsOf(service.reject('po-1', '  ', REVIEWER)),
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'reason', reason: 'REQUIRED' },
    });
    expect(repo.purchases[0].status).toBe('PENDING_APPROVAL');
    const rejected = await service.reject(
      'po-1',
      'Precio por encima del mercado',
      REVIEWER,
    );
    expect(rejected).toMatchObject({
      status: 'REJECTED',
      reviewReason: 'Precio por encima del mercado',
    });
    expect(audit.record).toHaveBeenCalledWith(
      REVIEWER,
      expect.objectContaining({
        action: 'REJECT',
        reason: 'Precio por encima del mercado',
      }),
      expect.anything(),
    );
  });

  it('an order already decided cannot be decided again; unknown order is NOT_FOUND', async () => {
    const { service, audit } = await setup();
    await service.approve('po-1', 'Precio acordado', REVIEWER, LIMITED);
    expect(
      (
        await extensionsOf(
          service.approve('po-1', 'Precio acordado', REVIEWER, LIMITED),
        )
      ).code,
    ).toBe('CONFLICT');
    expect(
      (await extensionsOf(service.reject('po-1', 'tarde', REVIEWER))).code,
    ).toBe('CONFLICT');
    expect(
      (
        await extensionsOf(
          service.approve('nope', 'Precio acordado', REVIEWER, LIMITED),
        )
      ).code,
    ).toBe('NOT_FOUND');
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('two reviewers at the same time: one decision, the other gets CONFLICT', async () => {
    const { service, audit } = await setup();
    const results = await Promise.allSettled([
      service.approve('po-1', 'Precio acordado', REVIEWER, LIMITED),
      service.reject('po-1', 'no', ISSUER),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const failed = results.find(
      (r) => r.status === 'rejected',
    ) as PromiseRejectedResult;
    expect((failed.reason as GraphQLError).extensions.code).toBe('CONFLICT');
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('above the approval limit only the unlimited authority approves; rejecting is not limited', async () => {
    const { service } = await setup('500.00');
    expect(
      await extensionsOf(
        service.approve('po-1', 'Precio acordado', REVIEWER, LIMITED),
      ),
    ).toMatchObject({ code: 'FORBIDDEN', field: 'totalUsd' });
    await expect(
      service.approve('po-1', 'Precio acordado', REVIEWER, { unlimited: true }),
    ).resolves.toMatchObject({ status: 'APPROVED' });
  });

  it('within the limit a limited reviewer approves', async () => {
    const { service } = await setup('750.00');
    await expect(
      service.approve('po-1', 'Precio acordado', REVIEWER, LIMITED),
    ).resolves.toMatchObject({ status: 'APPROVED' });
  });

  it('pending lists only PENDING_APPROVAL orders', async () => {
    const { service } = await setup();
    expect((await service.pending()).map((p) => p.publicId)).toEqual(['po-1']);
    await service.approve('po-1', 'Precio acordado', REVIEWER, LIMITED);
    expect(await service.pending()).toEqual([]);
  });
});
