import { describe, expect, it, vi } from 'vitest';
import type { TransactionService } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import { NotificationService } from '../notifications/notifications.service.js';
import type { PushGateway } from '../notifications/push-gateway.js';
import { FakeNotificationRepository } from '../notifications/testing/fake-notification.repository.js';
import type { RbacService } from '../rbac/rbac.service.js';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import { LogPurchaseNotifier } from './purchase-notifier.js';

const ORDER = {
  id: 1n,
  publicId: '0190b3a0-0000-7000-8000-000000000042',
  orderNumber: 'OC-000042',
};
// 1: approve only; 2: approve + unlimited; 3: unlimited without approve (cannot call the mutation)
const HOLDERS: Record<string, bigint[]> = {
  'purchasing.order.approve': [1n, 2n],
  'purchasing.order.approve.unlimited': [2n, 3n],
};

function setup(limit: string | Error = '1000') {
  const repo = new FakeNotificationRepository();
  for (const id of [1n, 2n, 3n, 7n]) repo.seedStaff(id);
  const gateway: PushGateway = {
    send: vi.fn(async (tokens: string[]) => ({
      invalidTokens: [],
      retryableTokens: [],
      failedTokens: [],
      sentCount: tokens.length,
    })),
  };
  const rbac = {
    findUserIdsByPermission: vi.fn(async (code: string) => HOLDERS[code] ?? []),
  } as unknown as RbacService;
  const notifications = new NotificationService(
    repo,
    gateway,
    rbac,
    {} as TransactionService,
  );
  const parameters = {
    get: vi.fn(async () => {
      if (limit instanceof Error) throw limit;
      return new Prisma.Decimal(limit);
    }),
  } as unknown as SystemParameterService;
  const notifier = new LogPurchaseNotifier(notifications, parameters);
  const recipients = () =>
    [...repo.logs.values()]
      .map((l) => l.userId)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { repo, notifier, recipients };
}

describe('LogPurchaseNotifier with NotificationService (SE-05 / SE-06 / PL-18)', () => {
  it('within the limit tells whoever holds purchasing.order.approve', async () => {
    const { notifier, recipients, repo } = setup('1000');
    await notifier.approvalPending({ ...ORDER, totalUsd: '999.99' });
    expect(recipients()).toEqual([1n, 2n]);
    expect([...repo.logs.values()][0]).toMatchObject({
      notificationType: 'APPROVAL_PENDING',
      referenceEntity: 'Purchase',
      referenceId: ORDER.publicId,
    });
  });

  it('above the limit tells only those who can approve it (approve and approve.unlimited)', async () => {
    const { notifier, recipients } = setup('1000');
    await notifier.approvalPending({
      ...ORDER,
      totalUsd: new Prisma.Decimal('1000.01'),
    });
    expect(recipients()).toEqual([2n]);
  });

  it('a limit of 0 means no limit', async () => {
    const { notifier, recipients } = setup('0');
    await notifier.approvalPending({ ...ORDER, totalUsd: '50000' });
    expect(recipients()).toEqual([1n, 2n]);
  });

  it('when the limit cannot be read, tells only unlimited approvers', async () => {
    const { notifier, recipients } = setup(new Error('not seeded'));
    await notifier.approvalPending({ ...ORDER, totalUsd: '10' });
    expect(recipients()).toEqual([2n]);
  });

  it('sends the decision to the creator as APPROVAL_DECISION', async () => {
    const { notifier, repo } = setup();
    await notifier.decided({ ...ORDER, status: 'REJECTED', createdBy: 7n });
    expect([...repo.logs.values()]).toMatchObject([
      {
        userId: 7n,
        notificationType: 'APPROVAL_DECISION',
        title: 'Orden de compra rechazada',
        referenceId: ORDER.publicId,
      },
    ]);
  });
});
