import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { AuditService } from './../src/audit/audit.service.js';
import { TransactionService } from './../src/common/transaction.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser } from './helpers/auth-e2e.helper.js';

describe(
  'AuditLog immutability, transactions, RBAC, and performance (e2e)',
  { timeout: 120_000 },
  () => {
    let app: INestApplication<App>;
    let prisma: PrismaService;
    let auditService: AuditService;
    let txService: TransactionService;
    const s = Date.now().toString(36);
    const gerenteUsername = `audit-ger-${s}`;
    const vendedorUsername = `audit-ven-${s}`;
    let gerenteToken = '';
    let vendedorToken = '';
    let gerenteId = 0n;
    const createdUserIds: bigint[] = [];

    const gql = (
      query: string,
      variables: Record<string, unknown> = {},
      bearer?: string,
      headers: Record<string, string> = {},
    ) => {
      let req = request(app.getHttpServer())
        .post('/graphql')
        .send({ query, variables });
      if (bearer) req = req.set('Authorization', `Bearer ${bearer}`);
      for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
      return req;
    };

    async function createUserWithRole(username: string, roleCode: string) {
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
      const role = await prisma.role.findUniqueOrThrow({
        where: { code: roleCode },
        select: { id: true },
      });
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      await app.get(RbacService).invalidateUser(user.publicId);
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
      auditService = app.get(AuditService);
      txService = app.get(TransactionService);

      const g = await createUserWithRole(gerenteUsername, 'GERENTE');
      gerenteToken = g.token;
      gerenteId = g.id;
      const v = await createUserWithRole(vendedorUsername, 'VENDEDOR');
      vendedorToken = v.token;
    });

    afterAll(async () => {
      // AuditLog is immutable (RNF-02): deactivate test users rather than deleting audited users.
      if (createdUserIds.length > 0) {
        await prisma.user.updateMany({
          where: { id: { in: createdUserIds } },
          data: { isActive: false },
        });
      }
      await app.close();
    });

    it('rolls back AuditLog when the surrounding transaction fails (RF-02)', async () => {
      const rolledBackDocId = randomUUID();
      await expect(
        txService.run(async (tx) => {
          await auditService.record(
            { userId: gerenteId, traceId: `rb-${s}` },
            {
              action: 'UPDATE',
              entityName: 'Product',
              entityPublicId: rolledBackDocId,
              newValues: { priceUsd: '99.00' },
            },
            tx,
          );
          throw new Error('Simulated failure after audit');
        }),
      ).rejects.toThrow();

      const rows = await prisma.auditLog.findMany({
        where: { entityPublicId: rolledBackDocId },
      });
      expect(rows).toHaveLength(0);
    });

    it('rejects UPDATE, DELETE, and TRUNCATE on AuditLog via PostgreSQL triggers (RF-03, RT-04)', async () => {
      const docId = randomUUID();
      await txService.run(async (tx) => {
        await auditService.record(
          { userId: gerenteId, traceId: `imm-${s}` },
          {
            action: 'CREATE',
            entityName: 'Product',
            entityPublicId: docId,
            newValues: {
              name: 'Filtro de aceite',
              password_hash: 'must-be-stripped',
            },
          },
          tx,
        );
      });

      const row = await prisma.auditLog.findFirstOrThrow({
        where: { entityPublicId: docId },
      });
      expect(JSON.stringify(row.newValues)).not.toContain('must-be-stripped');

      await expect(
        prisma.$executeRaw`UPDATE "AuditLog" SET reason = 'tampered' WHERE id = ${row.id}`,
      ).rejects.toThrow(/append-only/i);

      await expect(
        prisma.$executeRaw`DELETE FROM "AuditLog" WHERE id = ${row.id}`,
      ).rejects.toThrow(/append-only/i);

      await expect(
        prisma.$executeRawUnsafe(`TRUNCATE TABLE "AuditLog"`),
      ).rejects.toThrow(/append-only/i);

      // No GraphQL mutations exist for AuditLog
      const noMut = await gql(
        `mutation { deleteAuditLog(id: "${row.id}") { id } }`,
        {},
        gerenteToken,
      );
      expect(noMut.body.errors?.[0]?.extensions?.code).toBe(
        'GRAPHQL_VALIDATION_FAILED',
      );
    });

    it('enforces RBAC (GERENTE allowed, VENDEDOR FORBIDDEN, anonymous UNAUTHENTICATED) and propagates x-request-id into extensions.traceId', async () => {
      const docId = randomUUID();
      await txService.run(async (tx) => {
        await auditService.record(
          { userId: gerenteId, traceId: `rbac-${s}` },
          {
            action: 'APPROVE',
            entityName: 'Purchase',
            entityPublicId: docId,
            reason: 'Aprobación e2e',
          },
          tx,
        );
      });

      const from = new Date(Date.now() - 24 * 3_600_000).toISOString();
      const to = new Date(Date.now() + 60_000).toISOString();
      const QUERY = `query($filter: AuditLogFilter!) {
      auditLogs(filter: $filter, take: 10) { id action entityName entityPublicId reason traceId newValues }
      auditLogsCount(filter: $filter)
    }`;

      // Anonymous -> UNAUTHENTICATED, and extensions.traceId matches incoming x-request-id
      const customTrace = `trace-e2e-${s}`;
      const anon = await gql(QUERY, { filter: { from, to } }, undefined, {
        'x-request-id': customTrace,
      });
      expect(anon.body.errors?.[0]?.extensions).toMatchObject({
        code: 'UNAUTHENTICATED',
        traceId: customTrace,
      });

      // VENDEDOR -> FORBIDDEN
      const vendor = await gql(QUERY, { filter: { from, to } }, vendedorToken);
      expect(vendor.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

      // GERENTE -> succeeds and returns the recorded entry
      const manager = await gql(
        QUERY,
        { filter: { from, to, entityName: 'Purchase', entityPublicId: docId } },
        gerenteToken,
      ).expect(200);

      expect(manager.body.errors).toBeUndefined();
      expect(manager.body.data.auditLogsCount).toBe(1);
      expect(manager.body.data.auditLogs[0]).toMatchObject({
        action: 'APPROVE',
        entityName: 'Purchase',
        entityPublicId: docId,
        reason: 'Aprobación e2e',
      });

      // A 30-day window is accepted (RT-05); its speed is checked in the database below (RT-09)
      const monthFrom = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const monthRes = await gql(
        QUERY,
        { filter: { from: monthFrom, to } },
        gerenteToken,
      ).expect(200);
      expect(monthRes.body.errors).toBeUndefined();
    });

    it('answers a month of records from the created_at index within 3 s (RT-09)', async () => {
      // Measured in the database with EXPLAIN ANALYZE: no network, app or test-runner noise, and no
      // rows seeded (AuditLog is append-only, test rows could never be removed). Sequential scans
      // are switched off so the plan must come from an AuditLog index whatever the table size.
      const to = new Date();
      const from = new Date(to.getTime() - 30 * 86_400_000);
      const [explain] = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET LOCAL enable_seqscan = off`;
        return tx.$queryRaw<{ 'QUERY PLAN': ExplainResult }[]>`
          EXPLAIN (ANALYZE, FORMAT JSON)
          SELECT * FROM "AuditLog"
          WHERE created_at >= ${from} AND created_at <= ${to}
          ORDER BY created_at DESC, id DESC
          LIMIT 50`;
      });
      const [result] = explain['QUERY PLAN'];
      expect(indexesOf(result.Plan)).toContain('audit_log_created_at_idx');
      expect(result['Execution Time']).toBeLessThan(3000);
    });
  },
);

interface PlanNode {
  'Index Name'?: string;
  Plans?: PlanNode[];
}

type ExplainResult = { Plan: PlanNode; 'Execution Time': number }[];

/** Every index a query plan reads, from the root down. */
function indexesOf(node: PlanNode): string[] {
  return [
    ...(node['Index Name'] ? [node['Index Name']] : []),
    ...(node.Plans ?? []).flatMap(indexesOf),
  ];
}
