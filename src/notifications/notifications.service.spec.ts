import { describe, expect, it, vi } from 'vitest';
import type { TransactionService, Tx } from '../common/transaction.js';
import type { RbacService } from '../rbac/rbac.service.js';
import { NotificationService } from './notifications.service.js';
import type {
  PushGateway,
  PushMessage,
  PushSendResult,
} from './push-gateway.js';
import { FakeNotificationRepository } from './testing/fake-notification.repository.js';

function setup(options?: {
  permissionUsers?: Record<string, bigint[]>;
  sendImpl?: (tokens: string[], message: PushMessage) => Promise<PushSendResult>;
}) {
  const repo = new FakeNotificationRepository();
  const sentCalls: Array<{ tokens: string[]; message: PushMessage }> = [];

  const gateway: PushGateway = {
    send: vi.fn(async (tokens, message) => {
      sentCalls.push({ tokens: [...tokens], message });
      if (options?.sendImpl) return options.sendImpl(tokens, message);
      return {
        invalidTokens: [],
        retryableTokens: [],
        sentCount: tokens.length,
      };
    }),
  };

  const rbac = {
    findUserIdsByPermission: vi.fn(
      async (perm: string) => options?.permissionUsers?.[perm] ?? [],
    ),
  } as unknown as RbacService;

  const afterCommitFns: Array<() => void | Promise<void>> = [];
  const transactions = {
    afterCommit: vi.fn((_tx: Tx, fn: () => void | Promise<void>) => {
      afterCommitFns.push(fn);
    }),
  } as unknown as TransactionService;

  const service = new NotificationService(repo, gateway, rbac, transactions);
  service.sleep = async () => {};

  const triggerCommit = async () => {
    const fns = afterCommitFns.splice(0, afterCommitFns.length);
    for (const fn of fns) await fn();
    await service.flushPendingDispatches();
  };

  return {
    repo,
    gateway,
    rbac,
    transactions,
    service,
    sentCalls,
    triggerCommit,
  };
}

describe('NotificationService (PL-18)', () => {
  it('resolves recipients by permission and userIds (staff only), creates one log per recipient, and pushes only to active devices', async () => {
    const { repo, service, sentCalls, triggerCommit } = setup({
      permissionUsers: { 'purchasing.order.approve': [1n, 2n] },
    });
    repo.seedStaff(1n);
    repo.seedStaff(2n);
    repo.seedStaff(3n);
    // User 99 is a customer (no active role)

    await service.registerDevice(1n, {
      fcmToken: 'tok-u1-active',
      deviceId: 'd1',
      platform: 'ANDROID',
    });
    await service.registerDevice(1n, {
      fcmToken: 'tok-u1-inactive',
      deviceId: 'd2',
      platform: 'IOS',
    });
    await service.unregisterDevice(1n, 'd2');
    await service.registerDevice(3n, {
      fcmToken: 'tok-u3-active',
      deviceId: 'd3',
      platform: 'WEB',
    });

    const fakeTx = {} as Tx;
    const logs = await service.notify(
      {
        permission: 'purchasing.order.approve',
        userIds: [2n, 3n, 99n], // 2n deduplicated, 99n excluded (customer)
        type: 'APPROVAL_PENDING',
        referenceEntity: 'Purchase',
        referenceId: '01950000-0000-7000-8000-000000000055',
        meta: { orderNumber: 'OC-000010' },
      },
      fakeTx,
    );

    expect(logs).toHaveLength(3);
    expect(logs.map((l) => l.userId).sort()).toEqual([1n, 2n, 3n]);
    // Push has NOT been sent before commit
    expect(sentCalls).toHaveLength(0);

    await triggerCommit();

    // Only active tokens of u1 and u3 received pushes; u2 had no device but still got inbox log
    expect(sentCalls).toHaveLength(2);
    expect(sentCalls.map((c) => c.tokens).flat().sort()).toEqual([
      'tok-u1-active',
      'tok-u3-active',
    ]);
  });

  it('deactivates invalid FCM tokens while preserving inbox log, and retries transient failures without throwing', async () => {
    let attempts = 0;
    const { repo, service } = setup({
      sendImpl: async (tokens) => {
        attempts++;
        if (attempts === 1) {
          return {
            invalidTokens: tokens.filter((t) => t === 'tok-bad'),
            retryableTokens: tokens.filter((t) => t === 'tok-flaky'),
            sentCount: 0,
          };
        }
        return {
          invalidTokens: [],
          retryableTokens: [],
          sentCount: tokens.length,
        };
      },
    });
    repo.seedStaff(1n);
    await service.registerDevice(1n, {
      fcmToken: 'tok-bad',
      deviceId: 'd-bad',
      platform: 'ANDROID',
    });
    await service.registerDevice(1n, {
      fcmToken: 'tok-flaky',
      deviceId: 'd-flaky',
      platform: 'IOS',
    });

    const logs = await service.notify({
      userIds: [1n],
      type: 'STOCK_ALERT',
      referenceEntity: 'Product',
      referenceId: '01950000-0000-7000-8000-000000000066',
    });
    await service.flushPendingDispatches();

    expect(attempts).toBe(2);
    // Bad token deactivated; flaky token stayed active
    expect(repo.devices.get('tok-bad')?.isActive).toBe(false);
    expect(repo.devices.get('tok-flaky')?.isActive).toBe(true);
    // Notification remains intact in inbox
    expect(repo.logs.get(logs[0].publicId)).toBeDefined();
  });

  it('never throws when gateway completely fails after exhausting retries', async () => {
    let attempts = 0;
    const { repo, service } = setup({
      sendImpl: async () => {
        attempts++;
        throw new Error('FCM unreachable');
      },
    });
    repo.seedStaff(1n);
    await service.registerDevice(1n, {
      fcmToken: 'tok-1',
      deviceId: 'd1',
      platform: 'ANDROID',
    });

    await expect(
      service.notify({
        userIds: [1n],
        type: 'STOCK_ALERT',
        referenceEntity: 'Product',
        referenceId: '01950000-0000-7000-8000-000000000077',
      }),
    ).resolves.toHaveLength(1);
    await service.flushPendingDispatches();

    // 1 initial attempt + 3 retries = 4 total attempts; device stays active
    expect(attempts).toBe(4);
    expect(repo.devices.get('tok-1')?.isActive).toBe(true);
  });

  it('enforces staff-only access (RF-05), fcmToken reassignment on upsert, and inbox user isolation', async () => {
    const { repo, service } = setup();
    repo.seedStaff(1n);
    repo.seedStaff(2n);

    // Customer (user 99 without role) gets FORBIDDEN
    await expect(
      service.registerDevice(99n, {
        fcmToken: 'tok-cust',
        deviceId: 'd-cust',
        platform: 'ANDROID',
      }),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    await expect(service.myNotifications(99n)).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });

    // Reassigning same fcmToken transfers ownership to new staff user
    await service.registerDevice(1n, {
      fcmToken: 'shared-token',
      deviceId: 'dev-a',
      platform: 'ANDROID',
    });
    const moved = await service.registerDevice(2n, {
      fcmToken: 'shared-token',
      deviceId: 'dev-b',
      platform: 'ANDROID',
    });
    expect(moved.userId).toBe(2n);
    expect(moved.isActive).toBe(true);

    // Inbox isolation: user 2 cannot read/mark user 1's notification -> NOT_FOUND
    const [log1] = await service.notify({
      userIds: [1n],
      type: 'STOCK_ALERT',
    });
    await service.flushPendingDispatches();

    expect(await service.unreadNotificationsCount(1n)).toBe(1);
    await expect(
      service.markNotificationRead(2n, log1.publicId),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });

    const read = await service.markNotificationRead(1n, log1.publicId);
    expect(read.isRead).toBe(true);
    expect(read.readAt).not.toBeNull();
    expect(await service.unreadNotificationsCount(1n)).toBe(0);
  });
});
