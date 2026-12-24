import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { TransactionService } from './../src/common/transaction.js';
import { NotificationService } from './../src/notifications/notifications.service.js';
import {
  PUSH_GATEWAY,
  type PushGateway,
  type PushMessage,
} from './../src/notifications/push-gateway.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser } from './helpers/auth-e2e.helper.js';

describe(
  'Push Notifications & Staff Inbox (PL-18 e2e)',
  { timeout: 120_000 },
  () => {
    let app: INestApplication<App>;
    let prisma: PrismaService;
    let notifications: NotificationService;
    let transactions: TransactionService;
    const s = Date.now().toString(36);
    const createdUserIds: bigint[] = [];

    const sentPushes: Array<{
      tokens: string[];
      message: PushMessage;
      atMs: number;
    }> = [];
    let invalidTokenTarget = '';

    let managerToken = '';
    let managerId = 0n;
    let sellerToken = '';
    let sellerId = 0n;
    let customerToken = '';

    const gql = (
      query: string,
      variables: Record<string, unknown> = {},
      bearer?: string,
    ) => {
      let req = request(app.getHttpServer())
        .post('/graphql')
        .send({ query, variables });
      if (bearer) req = req.set('Authorization', `Bearer ${bearer}`);
      return req;
    };

    async function createUser(username: string, roleCode?: string) {
      const signed = await registerVerifiedUser(app, prisma, {
        username,
        email: `${username}@example.test`,
        fullName: username,
        password: 'clave-de-prueba-1',
      });
      const user = await prisma.user.findUniqueOrThrow({
        where: { username },
        select: { id: true, publicId: true },
      });
      createdUserIds.push(user.id);
      if (roleCode) {
        const role = await prisma.role.findUniqueOrThrow({
          where: { code: roleCode },
          select: { id: true },
        });
        await prisma.userRole.create({
          data: { userId: user.id, roleId: role.id },
        });
        await app.get(RbacService).invalidateUser(user.publicId);
      }
      return { token: signed.accessToken, id: user.id };
    }

    beforeAll(async () => {
      const fakeGateway: PushGateway = {
        async send(tokens, message) {
          sentPushes.push({
            tokens: [...tokens],
            message,
            atMs: Date.now(),
          });
          const invalidTokens = tokens.filter((t) => t === invalidTokenTarget);
          return {
            invalidTokens,
            retryableTokens: [],
            failedTokens: [],
            sentCount: tokens.length - invalidTokens.length,
          };
        },
      };

      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PasswordHasher)
        .useValue(new PasswordHasher({ logN: 10 }))
        .overrideProvider(PUSH_GATEWAY)
        .useValue(fakeGateway)
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
      prisma = app.get(PrismaService);
      notifications = app.get(NotificationService);
      transactions = app.get(TransactionService);

      const mgr = await createUser(`nt-ger-${s}`, 'GERENTE');
      const sel = await createUser(`nt-ven-${s}`, 'VENDEDOR');
      const cli = await createUser(`nt-cli-${s}`);
      managerToken = mgr.token;
      managerId = mgr.id;
      sellerToken = sel.token;
      sellerId = sel.id;
      customerToken = cli.token;
    });

    afterAll(async () => {
      if (createdUserIds.length > 0) {
        await prisma.user.updateMany({
          where: { id: { in: createdUserIds } },
          data: { isActive: false },
        });
      }
      await app.close();
    });

    it('registers device, delivers notification within 1 minute after commit, rolls back cleanly, deactivates invalid tokens, and isolates inbox', async () => {
      // 1. Customer without roles gets FORBIDDEN (RF-05)
      const cliReg = await gql(
        `mutation($input: RegisterDeviceInput!) {
          registerDevice(input: $input) { publicId }
        }`,
        {
          input: {
            fcmToken: `fcm-cli-${s}`,
            deviceId: `dev-cli-${s}`,
            platform: 'ANDROID',
          },
        },
        customerToken,
      );
      expect(cliReg.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

      // 2. Manager registers two devices (one will become invalid on FCM)
      const validFcm = `fcm-mgr-ok-${s}`;
      const badFcm = `fcm-mgr-bad-${s}`;
      invalidTokenTarget = badFcm;

      for (const [fcmToken, deviceId] of [
        [validFcm, `dev-ok-${s}`],
        [badFcm, `dev-bad-${s}`],
      ]) {
        const reg = await gql(
          `mutation($input: RegisterDeviceInput!) {
            registerDevice(input: $input) { publicId fcmToken isActive platform }
          }`,
          {
            input: { fcmToken, deviceId, platform: 'ANDROID', appVersion: '1.0.0' },
          },
          managerToken,
        ).expect(200);
        expect(reg.body.errors).toBeUndefined();
        expect(reg.body.data.registerDevice.isActive).toBe(true);
      }

      // 3. Rolled-back transaction leaves NO NotificationLog and sends NO push (RT-04)
      const rolledRef = randomUUID();
      await expect(
        transactions.run(async (tx) => {
          await notifications.notify(
            {
              userIds: [managerId],
              type: 'STOCK_ALERT',
              referenceEntity: 'Product',
              referenceId: rolledRef,
            },
            tx,
          );
          throw new Error('force rollback');
        }),
      ).rejects.toThrow();
      await notifications.flushPendingDispatches();
      expect(
        await prisma.notificationLog.count({ where: { referenceId: rolledRef } }),
      ).toBe(0);
      expect(sentPushes).toHaveLength(0);

      // 4. Committed transaction creates NotificationLog and dispatches within 1 minute (RF-01 / RT-04)
      const refId = randomUUID();
      const startedAt = Date.now();
      await transactions.run(async (tx) => {
        await notifications.notify(
          {
            userIds: [managerId],
            type: 'STOCK_ALERT',
            referenceEntity: 'Product',
            referenceId: refId,
            meta: { productName: 'Bujía NGK' },
          },
          tx,
        );
      });
      await notifications.flushPendingDispatches();

      expect(sentPushes).toHaveLength(1);
      expect(sentPushes[0].atMs - startedAt).toBeLessThan(60_000);
      expect(sentPushes[0].message.data.referenceId).toBe(refId);

      // Invalid FCM token device was deactivated automatically; valid device stayed active (RF-04 / RT-05)
      const badDevice = await prisma.userDevice.findUniqueOrThrow({
        where: { fcmToken: badFcm },
      });
      const okDevice = await prisma.userDevice.findUniqueOrThrow({
        where: { fcmToken: validFcm },
      });
      expect(badDevice.isActive).toBe(false);
      expect(okDevice.isActive).toBe(true);

      // 5. Manager reads inbox & unread count
      const countRes = await gql(
        `{ unreadNotificationsCount }`,
        {},
        managerToken,
      ).expect(200);
      expect(countRes.body.data.unreadNotificationsCount).toBeGreaterThanOrEqual(
        1,
      );

      const inboxRes = await gql(
        `{ myNotifications(unreadOnly: true, skip: 0, take: 10) { publicId title referenceEntity referenceId isRead } }`,
        {},
        managerToken,
      ).expect(200);
      const item = inboxRes.body.data.myNotifications.find(
        (n: { referenceId: string }) => n.referenceId === refId,
      );
      expect(item).toBeDefined();
      expect(item.isRead).toBe(false);

      // 6. Seller (different staff user) cannot mark manager's notification read -> NOT_FOUND
      const foreignMark = await gql(
        `mutation($id: String!) { markNotificationRead(id: $id) { publicId } }`,
        { id: item.publicId },
        sellerToken,
      );
      expect(foreignMark.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');

      // 7. Manager marks notification read -> isRead = true, readAt set
      const markRes = await gql(
        `mutation($id: String!) { markNotificationRead(id: $id) { publicId isRead readAt } }`,
        { id: item.publicId },
        managerToken,
      ).expect(200);
      expect(markRes.body.data.markNotificationRead.isRead).toBe(true);
      expect(markRes.body.data.markNotificationRead.readAt).not.toBeNull();

      // 8. Permission-based notify reaches staff with purchasing.order.approve (GERENTE) and NOT VENDEDOR
      const permRef = randomUUID();
      await notifications.notify({
        permission: 'purchasing.order.approve',
        type: 'APPROVAL_PENDING',
        referenceEntity: 'Purchase',
        referenceId: permRef,
        meta: { orderNumber: `OC-${s}` },
      });
      await notifications.flushPendingDispatches();

      const mgrPermLogs = await prisma.notificationLog.count({
        where: { userId: managerId, referenceId: permRef },
      });
      const selPermLogs = await prisma.notificationLog.count({
        where: { userId: sellerId, referenceId: permRef },
      });
      expect(mgrPermLogs).toBe(1);
      expect(selPermLogs).toBe(0);
    });

    it('keeps one active token per device: rotation and a new owner deactivate the previous row', async () => {
      const deviceId = `dev-shared-${s}`;
      const register = (fcmToken: string, bearer: string) =>
        gql(
          `mutation($input: RegisterDeviceInput!) {
            registerDevice(input: $input) { publicId isActive }
          }`,
          { input: { fcmToken, deviceId, platform: 'ANDROID' } },
          bearer,
        ).expect(200);

      const first = await register(`fcm-rot-1-${s}`, managerToken);
      expect(first.body.errors).toBeUndefined();
      await register(`fcm-rot-2-${s}`, managerToken);
      // The seller signs in on the same phone
      await register(`fcm-rot-3-${s}`, sellerToken);

      const rows = await prisma.userDevice.findMany({
        where: { deviceId },
        select: { fcmToken: true, userId: true, isActive: true },
      });
      const active = rows.filter((r) => r.isActive);
      expect(rows).toHaveLength(3);
      expect(active).toEqual([
        { fcmToken: `fcm-rot-3-${s}`, userId: sellerId, isActive: true },
      ]);
    });

    it('does not expose other users devices or notices through User (rbac.manage holders included)', async () => {
      const res = await gql(
        `{ users(take: 1) { id userDevices { fcmToken } notificationLogs { title } } }`,
        {},
        managerToken,
      );
      expect(res.body.errors?.[0]?.extensions?.code).toBe(
        'GRAPHQL_VALIDATION_FAILED',
      );
    });

    it('keeps a referenceId that is not a UUID out of the row without failing the transaction', async () => {
      const marker = `nt-ref-${s}`;
      const result = await transactions.run(async (tx) => {
        const logs = await notifications.notify(
          {
            userIds: [managerId],
            type: 'STOCK_ALERT',
            referenceEntity: 'Product',
            referenceId: 'not-a-uuid',
            title: marker,
          },
          tx,
        );
        return logs.length;
      });
      expect(result).toBe(1);
      const row = await prisma.notificationLog.findFirstOrThrow({
        where: { userId: managerId, title: marker },
      });
      expect(row.referenceId).toBeNull();
    });
  },
);
