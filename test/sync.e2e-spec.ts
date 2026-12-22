import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser } from './helpers/auth-e2e.helper.js';

describe('Offline Sync Queue & Conflict Review (PL-01 e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);
  const createdUserIds: bigint[] = [];
  const createdSyncPublicIds: string[] = [];

  let managerToken = '';
  let vendorToken = '';
  let customerToken = '';
  let productId = 0n;
  let productPriceUsd = '';

  const gql = (query: string, variables: Record<string, unknown> = {}, bearer?: string) => {
    let req = request(app.getHttpServer()).post('/graphql').send({ query, variables });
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
      await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
      await app.get(RbacService).invalidateUser(user.publicId);
    }
    return { token: signed.accessToken, id: user.id };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const mgr = await createUser(`sync-ger-${s}`, 'GERENTE');
    const ven = await createUser(`sync-ven-${s}`, 'VENDEDOR');
    const cli = await createUser(`sync-cli-${s}`);
    managerToken = mgr.token;
    vendorToken = ven.token;
    customerToken = cli.token;

    const product = await prisma.product.findFirstOrThrow({
      where: { isActive: true, qtyAvailable: { gte: 1 } },
      select: { id: true, priceUsd: true },
    });
    productId = product.id;
    productPriceUsd = product.priceUsd.toFixed(2);
  });

  afterAll(async () => {
    if (createdSyncPublicIds.length > 0) {
      await prisma.syncQueueLog.deleteMany({
        where: { publicId: { in: createdSyncPublicIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.updateMany({
        where: { id: { in: createdUserIds } },
        data: { isActive: false },
      });
    }
    await app.close();
  });

  const SYNC_MUTATION = `
    mutation($input: SyncBatchInput!) {
      syncOperations(input: $input) { publicId status conflictReason }
    }
  `;
  const LIST_QUERY = `
    query($filter: SyncOperationsFilterInput, $take: Int) {
      syncOperations(filter: $filter, take: $take) { publicId status conflictReason }
    }
  `;
  const RESOLVE_MUTATION = `
    mutation($input: ResolveSyncOperationInput!) {
      resolveSyncOperation(input: $input) { publicId status reviewedBy resolvedAt }
    }
  `;

  it('enforces RBAC by role, idempotency across 10 resends, conflict detection, and manual review', async () => {
    const opId = randomUUID();
    createdSyncPublicIds.push(opId);
    const nowIso = new Date().toISOString();

    // Customer without sync.operation.submit is rejected
    const forbidden = await gql(
      SYNC_MUTATION,
      {
        input: {
          deviceId: `dev-${s}`,
          operations: [
            {
              publicId: opId,
              operationType: 'QUICK_ORDER',
              payload: {
                lines: [{ productId: String(productId), qty: 1, expectedPriceUsd: productPriceUsd }],
              },
              createdOfflineAt: nowIso,
            },
          ],
        },
      },
      customerToken,
    );
    expect(forbidden.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    // 10 resends of the same operation by VENDEDOR leave exactly 1 row
    const payload = {
      lines: [{ productId: String(productId), qty: 1, expectedPriceUsd: productPriceUsd }],
    };
    for (let i = 0; i < 10; i++) {
      const res = await gql(
        SYNC_MUTATION,
        {
          input: {
            deviceId: `dev-${s}`,
            operations: [
              {
                publicId: opId,
                operationType: 'QUICK_ORDER',
                payload,
                createdOfflineAt: nowIso,
              },
            ],
          },
        },
        vendorToken,
      ).expect(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data.syncOperations).toEqual([
        { publicId: opId, status: 'PENDING', conflictReason: null },
      ]);
    }
    const count = await prisma.syncQueueLog.count({ where: { publicId: opId } });
    expect(count).toBe(1);

    // Price mismatch produces CONFLICT_DETECTED; VENDEDOR cannot resolve, GERENTE can
    const conflictId = randomUUID();
    createdSyncPublicIds.push(conflictId);
    const conflictRes = await gql(
      SYNC_MUTATION,
      {
        input: {
          deviceId: `dev-${s}`,
          operations: [
            {
              publicId: conflictId,
              operationType: 'QUICK_ORDER',
              payload: {
                lines: [{ productId: String(productId), qty: 1, expectedPriceUsd: '0.01' }],
              },
              createdOfflineAt: nowIso,
            },
          ],
        },
      },
      vendorToken,
    ).expect(200);
    expect(conflictRes.body.data.syncOperations[0].status).toBe('CONFLICT_DETECTED');
    expect(conflictRes.body.data.syncOperations[0].conflictReason).toContain('PRICE_CHANGED');

    const vendorResolve = await gql(
      RESOLVE_MUTATION,
      { input: { publicId: conflictId, decision: 'DISCARD', reason: 'Intento sin permiso' } },
      vendorToken,
    );
    expect(vendorResolve.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    const mgrResolve = await gql(
      RESOLVE_MUTATION,
      { input: { publicId: conflictId, decision: 'DISCARD', reason: 'Descartado por cambio de precio' } },
      managerToken,
    ).expect(200);
    expect(mgrResolve.body.errors).toBeUndefined();
    expect(mgrResolve.body.data.resolveSyncOperation.status).toBe('DISCARDED');
    expect(mgrResolve.body.data.resolveSyncOperation.resolvedAt).toBeTruthy();

    // GERENTE can list operations across users
    const listed = await gql(
      LIST_QUERY,
      { filter: { deviceId: `dev-${s}` }, take: 20 },
      managerToken,
    ).expect(200);
    expect(listed.body.data.syncOperations.length).toBeGreaterThanOrEqual(2);
  });

  it('processes a batch of 100 operations in less than 60 seconds (RF-04 / RT-04)', async () => {
    const baseMs = Date.now() - 60_000;
    const ops = Array.from({ length: 100 }, (_, i) => {
      const id = randomUUID();
      createdSyncPublicIds.push(id);
      return {
        publicId: id,
        operationType: 'QUICK_ORDER',
        payload: {
          lines: [{ productId: String(productId), qty: 1, expectedPriceUsd: productPriceUsd }],
        },
        createdOfflineAt: new Date(baseMs + i * 500).toISOString(),
      };
    });

    const startedAt = Date.now();
    const res = await gql(
      SYNC_MUTATION,
      { input: { deviceId: `batch-${s}`, operations: ops } },
      vendorToken,
    ).expect(200);
    const elapsedMs = Date.now() - startedAt;

    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.syncOperations).toHaveLength(100);
    expect(elapsedMs).toBeLessThan(60_000);
  });
});
