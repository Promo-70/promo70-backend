import { describe, expect, it, vi } from 'vitest';
import type { TransactionService, Tx } from '../common/transaction.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RbacService } from '../rbac/rbac.service.js';
import {
  NotificationService,
  type StaffUser,
} from './notifications.service.js';
import type {
  PushGateway,
  PushMessage,
  PushSendResult,
} from './push-gateway.js';
import { FakeNotificationRepository } from './testing/fake-notification.repository.js';

/** Staff user: active with at least one active role (RF-05). */
const staff = (id: bigint): StaffUser => ({ id, roles: ['GERENTE'] });
/** Customer who registered themselves: no roles. */
const customer = (id: bigint): StaffUser => ({ id, roles: [] });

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
        failedTokens: [],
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
    run: vi.fn(async <T>(fn: (tx: Tx) => Promise<T>) => fn({} as Tx)),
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

    await service.registerDevice(staff(1n), {
      fcmToken: 'tok-u1-active',
      deviceId: 'd1',
      platform: 'ANDROID',
    });
    await service.registerDevice(staff(1n), {
      fcmToken: 'tok-u1-inactive',
      deviceId: 'd2',
      platform: 'IOS',
    });
    await service.unregisterDevice(staff(1n), 'd2');
    await service.registerDevice(staff(3n), {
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
    expect(
      logs.map((l) => l.userId).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual([1n, 2n, 3n]);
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
            failedTokens: [],
            sentCount: 0,
          };
        }
        return {
          invalidTokens: [],
          retryableTokens: [],
          failedTokens: [],
          sentCount: tokens.length,
        };
      },
    });
    repo.seedStaff(1n);
    await service.registerDevice(staff(1n), {
      fcmToken: 'tok-bad',
      deviceId: 'd-bad',
      platform: 'ANDROID',
    });
    await service.registerDevice(staff(1n), {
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
    await service.registerDevice(staff(1n), {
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
      service.registerDevice(customer(99n), {
        fcmToken: 'tok-cust',
        deviceId: 'd-cust',
        platform: 'ANDROID',
      }),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    await expect(service.myNotifications(customer(99n))).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });

    // Reassigning same fcmToken transfers ownership to new staff user
    await service.registerDevice(staff(1n), {
      fcmToken: 'shared-token',
      deviceId: 'dev-a',
      platform: 'ANDROID',
    });
    const moved = await service.registerDevice(staff(2n), {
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

    expect(await service.unreadNotificationsCount(staff(1n))).toBe(1);
    await expect(
      service.markNotificationRead(staff(2n), log1.publicId),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });

    const read = await service.markNotificationRead(staff(1n), log1.publicId);
    expect(read.isRead).toBe(true);
    expect(read.readAt).not.toBeNull();
    expect(await service.unreadNotificationsCount(staff(1n))).toBe(0);
  });
});

describe('NotificationService review fixes (PL-18)', () => {
  const REF = '01950000-0000-7000-8000-000000000088';

  it('keeps one active token per deviceId: a rotated token or a new owner deactivates the previous row', async () => {
    const { repo, service, sentCalls } = setup();
    repo.seedStaff(1n);
    repo.seedStaff(2n);

    await service.registerDevice(staff(1n), {
      fcmToken: 'tok-old',
      deviceId: 'phone-1',
      platform: 'ANDROID',
    });
    // FCM rotated the token of the same phone
    await service.registerDevice(staff(1n), {
      fcmToken: 'tok-new',
      deviceId: 'phone-1',
      platform: 'ANDROID',
    });
    expect(repo.devices.get('tok-old')?.isActive).toBe(false);
    expect(repo.devices.get('tok-new')?.isActive).toBe(true);

    // Another user signs in on the same phone with a fresh token
    await service.registerDevice(staff(2n), {
      fcmToken: 'tok-user2',
      deviceId: 'phone-1',
      platform: 'ANDROID',
    });
    expect(repo.devices.get('tok-new')?.isActive).toBe(false);

    await service.notify({ userIds: [1n, 2n], type: 'STOCK_ALERT' });
    await service.flushPendingDispatches();
    // User 1 no longer gets pushes on the phone; user 2 gets exactly one
    expect(sentCalls.map((c) => c.tokens)).toEqual([['tok-user2']]);
  });

  it('registers the device inside a transaction', async () => {
    const { repo, service, transactions } = setup();
    const run = vi.spyOn(transactions, 'run');
    repo.seedStaff(1n);
    await service.registerDevice(staff(1n), {
      fcmToken: 'tok-1',
      deviceId: 'd1',
      platform: 'IOS',
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not resend to accepted tokens when deactivating the invalid ones fails', async () => {
    const { repo, service, sentCalls } = setup({
      sendImpl: async (tokens) => ({
        invalidTokens: tokens.filter((t) => t === 'tok-bad'),
        retryableTokens: [],
        failedTokens: [],
        sentCount: tokens.filter((t) => t !== 'tok-bad').length,
      }),
    });
    repo.seedStaff(1n);
    for (const [fcmToken, deviceId] of [
      ['tok-ok', 'd-ok'],
      ['tok-bad', 'd-bad'],
    ]) {
      await service.registerDevice(staff(1n), {
        fcmToken,
        deviceId,
        platform: 'ANDROID',
      });
    }
    const deactivate = vi.fn(async (_tokens: string[]): Promise<number> => {
      throw new Error('db down');
    });
    repo.deactivateDevicesByTokens = deactivate;

    await service.notify({ userIds: [1n], type: 'STOCK_ALERT' });
    await service.flushPendingDispatches();

    expect(sentCalls).toHaveLength(1);
    expect(deactivate).toHaveBeenCalledWith(['tok-bad']);
  });

  it('does not retry tokens that failed permanently and keeps their device active', async () => {
    let attempts = 0;
    const { repo, service } = setup({
      sendImpl: async (tokens) => {
        attempts++;
        return {
          invalidTokens: [],
          retryableTokens: [],
          failedTokens: tokens,
          sentCount: 0,
        };
      },
    });
    repo.seedStaff(1n);
    await service.registerDevice(staff(1n), {
      fcmToken: 'tok-1',
      deviceId: 'd1',
      platform: 'ANDROID',
    });
    await service.notify({ userIds: [1n], type: 'STOCK_ALERT' });
    await service.flushPendingDispatches();
    expect(attempts).toBe(1);
    expect(repo.devices.get('tok-1')?.isActive).toBe(true);
  });

  it('drops a referenceId that is not a UUID and a referenceEntity that does not fit, keeping the notice', async () => {
    const { repo, service } = setup();
    repo.seedStaff(1n);
    const [bad] = await service.notify({
      userIds: [1n],
      type: 'STOCK_ALERT',
      referenceEntity: 'X'.repeat(51),
      referenceId: 'OC-000123',
    });
    expect(bad.referenceId).toBeNull();
    expect(bad.referenceEntity).toBeNull();

    const [good] = await service.notify({
      userIds: [1n],
      type: 'STOCK_ALERT',
      referenceEntity: 'Product',
      referenceId: REF.toUpperCase(),
    });
    expect(good.referenceId).toBe(REF);
    expect(good.referenceEntity).toBe('Product');
  });

  it('with a list of permissions notifies only users holding all of them', async () => {
    const { repo, service } = setup({
      permissionUsers: {
        'purchasing.order.approve': [1n, 2n],
        'purchasing.order.approve.unlimited': [2n, 3n],
      },
    });
    repo.seedStaff(1n);
    const logs = await service.notify({
      permission: [
        'purchasing.order.approve',
        'purchasing.order.approve.unlimited',
      ],
      type: 'APPROVAL_PENDING',
    });
    expect(logs.map((l) => l.userId)).toEqual([2n]);
  });

  it('sends to at most 5 recipients at the same time and reaches all of them', async () => {
    let inFlight = 0;
    let peak = 0;
    const { repo, service, sentCalls } = setup({
      sendImpl: async (tokens) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 5));
        inFlight--;
        return {
          invalidTokens: [],
          retryableTokens: [],
          failedTokens: [],
          sentCount: tokens.length,
        };
      },
    });
    const ids = Array.from({ length: 12 }, (_, i) => BigInt(i + 1));
    for (const id of ids) {
      repo.seedStaff(id);
      await service.registerDevice(staff(id), {
        fcmToken: `tok-${id}`,
        deviceId: `d-${id}`,
        platform: 'ANDROID',
      });
    }
    await service.notify({ userIds: ids, type: 'STOCK_ALERT' });
    await service.flushPendingDispatches();
    expect(sentCalls).toHaveLength(12);
    expect(peak).toBeGreaterThan(1);
    expect(peak).toBeLessThanOrEqual(5);
  });

  it('waits for pushes in flight on shutdown, and stops waiting after the timeout', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { repo, service, sentCalls } = setup({
      sendImpl: async (tokens) => {
        await gate;
        return {
          invalidTokens: [],
          retryableTokens: [],
          failedTokens: [],
          sentCount: tokens.length,
        };
      },
    });
    repo.seedStaff(1n);
    await service.registerDevice(staff(1n), {
      fcmToken: 'tok-1',
      deviceId: 'd1',
      platform: 'ANDROID',
    });
    await service.notify({ userIds: [1n], type: 'STOCK_ALERT' });

    // Gate closed: the wait gives up after its timeout instead of hanging
    await expect(service.waitForDispatches(10)).resolves.toBe(false);

    const shutdown = service.waitForDispatches(5_000);
    release();
    await expect(shutdown).resolves.toBe(true);
    expect(sentCalls).toHaveLength(1);
    await expect(service.flushPendingDispatches()).resolves.toBeUndefined();
  });

  it('drains pushes in flight before Prisma disconnects on shutdown', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const order: string[] = [];
    const { repo, gateway, rbac, transactions } = setup({
      sendImpl: async (tokens) => {
        await gate;
        order.push('sent');
        return {
          invalidTokens: [],
          retryableTokens: [],
          failedTokens: [],
          sentCount: tokens.length,
        };
      },
    });
    let hook: (() => Promise<void>) | undefined;
    const prisma = {
      beforeDisconnect: vi.fn((h: () => Promise<void>) => {
        hook = h;
      }),
    };
    const service = new NotificationService(
      repo,
      gateway,
      rbac,
      transactions,
      undefined,
      prisma as unknown as PrismaService,
    );
    service.onModuleInit();
    expect(prisma.beforeDisconnect).toHaveBeenCalledTimes(1);

    repo.seedStaff(1n);
    await service.registerDevice(staff(1n), {
      fcmToken: 'tok-1',
      deviceId: 'd1',
      platform: 'ANDROID',
    });
    await service.notify({ userIds: [1n], type: 'STOCK_ALERT' });

    // Prisma's onModuleDestroy awaits the hook, then disconnects
    const disconnect = hook!().then(() => order.push('disconnect'));
    release();
    await disconnect;
    expect(order).toEqual(['sent', 'disconnect']);
    // The module's own destroy hook shares the same (finished) drain
    await expect(service.onModuleDestroy()).resolves.toBeUndefined();
  });
});
