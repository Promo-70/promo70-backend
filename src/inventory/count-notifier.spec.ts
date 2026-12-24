import { ConfigService } from '@nestjs/config';
import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { TransactionService } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import { NotificationService } from '../notifications/notifications.service.js';
import type { PushGateway } from '../notifications/push-gateway.js';
import {
  FakeNotificationRepository,
  FakeNotificationTx,
} from '../notifications/testing/fake-notification.repository.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RbacService } from '../rbac/rbac.service.js';
import { LogCountNotifier, type PendingCountNotice } from './count-notifier.js';

const NOTICE: PendingCountNotice = {
  publicId: '0190b3a0-0000-7000-8000-000000000001',
  locationId: 1n,
  countedBy: 5n,
  linesWithDifference: 2,
};
const SUPERVISOR = 9n;

/**
 * Real TransactionService and NotificationService over in-memory fakes: the fake transaction keeps
 * the notices staged until it commits, and `failures` scripts errors raised at commit time.
 */
function setup(failures: unknown[] = []) {
  const repo = new FakeNotificationRepository();
  repo.seedStaff(SUPERVISOR);
  const sent: string[][] = [];
  const gateway: PushGateway = {
    send: vi.fn(async (tokens: string[]) => {
      sent.push(tokens);
      return {
        invalidTokens: [],
        retryableTokens: [],
        failedTokens: [],
        sentCount: tokens.length,
      };
    }),
  };
  const rbac = {
    findUserIdsByPermission: vi.fn(async (code: string) =>
      code === 'inventory.adjustment.approve' ? [SUPERVISOR] : [],
    ),
  } as unknown as RbacService;
  const prisma = {
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = new FakeNotificationTx();
      const result = await fn(tx);
      const failure = failures.shift();
      if (failure) throw failure;
      repo.commit(tx);
      return result;
    }),
  };
  const transactions = new TransactionService(
    prisma as unknown as PrismaService,
    new ConfigService({}),
  );
  (transactions as unknown as { sleep: () => Promise<void> }).sleep =
    async () => {};
  const notifications = new NotificationService(
    repo,
    gateway,
    rbac,
    transactions,
  );
  notifications.sleep = async () => {};
  const notifier = new LogCountNotifier(notifications);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await notifications.flushPendingDispatches();
  };
  return { repo, sent, prisma, transactions, notifier, settle };
}

async function withDevice(repo: FakeNotificationRepository) {
  await repo.upsertDevice({
    userId: SUPERVISOR,
    fcmToken: 'tok-supervisor',
    deviceId: 'phone-9',
    platform: 'ANDROID',
    appVersion: null,
    now: new Date(),
  });
}

describe('LogCountNotifier with NotificationService (SE-08 / PL-18)', () => {
  it('writes the notice in the count transaction and pushes once after the commit', async () => {
    const { repo, sent, transactions, notifier, settle } = setup();
    await withDevice(repo);
    await transactions.run(async (tx) => {
      await notifier.pendingApproval(NOTICE, tx);
      // Not visible nor pushed before the commit
      expect(repo.logs.size).toBe(0);
      expect(sent).toHaveLength(0);
    });
    await settle();
    expect([...repo.logs.values()]).toMatchObject([
      {
        userId: SUPERVISOR,
        notificationType: 'APPROVAL_PENDING',
        referenceEntity: 'StockInventoryCount',
        referenceId: NOTICE.publicId,
      },
    ]);
    expect(sent).toEqual([['tok-supervisor']]);
  });

  it('a rolled-back count leaves no notice and sends no push', async () => {
    const { repo, sent, transactions, notifier, settle } = setup();
    await withDevice(repo);
    await expect(
      transactions.run(async (tx) => {
        await notifier.pendingApproval(NOTICE, tx);
        throw new GraphQLError('later step failed');
      }),
    ).rejects.toThrow('later step failed');
    await settle();
    expect(repo.logs.size).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it('a retried transaction leaves one notice and sends one push', async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError('conflict', {
      code: 'P2034',
      clientVersion: 'test',
    });
    const { repo, sent, prisma, transactions, notifier, settle } = setup([
      conflict,
    ]);
    await withDevice(repo);
    await transactions.run(async (tx) => {
      await notifier.pendingApproval(NOTICE, tx);
    });
    await settle();
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(repo.logs.size).toBe(1);
    expect(sent).toEqual([['tok-supervisor']]);
  });

  it('a failing notice never fails the count', async () => {
    const { repo, sent, transactions, notifier, settle } = setup();
    await withDevice(repo);
    repo.createLogs = vi.fn(async () => {
      throw new Error('insert failed');
    });
    await expect(
      transactions.run(async (tx) => {
        await notifier.pendingApproval(NOTICE, tx);
        return 'count kept';
      }),
    ).resolves.toBe('count kept');
    await settle();
    expect(sent).toHaveLength(0);
  });

  it('only logs when NotificationsModule is not loaded', async () => {
    await expect(
      new LogCountNotifier().pendingApproval(NOTICE),
    ).resolves.toBeUndefined();
  });
});
