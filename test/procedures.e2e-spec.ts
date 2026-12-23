import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import {
  ASSISTANT_GATEWAY,
  type AssistantGateway,
  type ProcedureAssistantGatewayRequest,
} from './../src/assistant/assistant.gateway.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser } from './helpers/auth-e2e.helper.js';

describe(
  'Procedures & role-scoped internal assistant (TH-01 e2e)',
  { timeout: 120_000 },
  () => {
    let app: INestApplication<App>;
    let prisma: PrismaService;
    const s = Date.now().toString(36);
    const createdUserIds: bigint[] = [];
    const createdDocIds: bigint[] = [];

    let vendorToken = '';
    let managerToken = '';
    let customerToken = '';
    let vendorDocId = 0n;
    let cashierDocId = 0n;
    let chunkPublicId = '';

    const fakeGateway: AssistantGateway = {
      query: vi.fn(() =>
        Promise.reject(new Error('SE-02 query not expected in TH-01 tests')),
      ),
      queryProcedures: vi.fn(async (req: ProcedureAssistantGatewayRequest) => ({
        status: 'ANSWER' as const,
        interpretation: {
          allowedCount: req.allowedProcedureDocumentIds.length,
        },
        answer: 'Sigue el paso 1 de la guía de ventas.',
        citations: [
          { knowledgeChunkPublicId: chunkPublicId, page: 1, section: 'Paso 1' },
        ],
        appliedProcedureDocumentIds: [...req.allowedProcedureDocumentIds],
      })),
    };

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
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PasswordHasher)
        .useValue(new PasswordHasher({ logN: 10 }))
        .overrideProvider(ASSISTANT_GATEWAY)
        .useValue(fakeGateway)
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
      prisma = app.get(PrismaService);

      const vendor = await createUser(`th-ven-${s}`, 'VENDEDOR');
      const manager = await createUser(`th-ger-${s}`, 'GERENTE');
      const customer = await createUser(`th-cli-${s}`);
      vendorToken = vendor.token;
      managerToken = manager.token;
      customerToken = customer.token;

      const vendedorRole = await prisma.role.findUniqueOrThrow({
        where: { code: 'VENDEDOR' },
        select: { id: true },
      });
      const cajeroRole = await prisma.role.findUniqueOrThrow({
        where: { code: 'CAJERO' },
        select: { id: true },
      });

      const docVen = await prisma.procedureDocument.create({
        data: {
          code: `TH-VEN-${s}`,
          title: `Procedimiento ventas ${s}`,
          docType: 'OPERATIONAL_PROCEDURE',
          contentMarkdown:
            '# Ventas\nConfirmar compatibilidad antes de facturar.',
          version: '1.0',
          isCurrent: true,
          publishedBy: manager.id,
          procedureRoleAccesses: { create: [{ roleId: vendedorRole.id }] },
        },
      });
      vendorDocId = docVen.id;
      createdDocIds.push(docVen.id);

      const docCaj = await prisma.procedureDocument.create({
        data: {
          code: `TH-CAJ-${s}`,
          title: `Procedimiento caja ${s}`,
          docType: 'OPERATIONAL_PROCEDURE',
          contentMarkdown: '# Caja\nSolo cajeros.',
          version: '1.0',
          isCurrent: true,
          publishedBy: manager.id,
          procedureRoleAccesses: { create: [{ roleId: cajeroRole.id }] },
        },
      });
      cashierDocId = docCaj.id;
      createdDocIds.push(docCaj.id);

      chunkPublicId = randomUUID();
      const zeroEmbedding = `[${Array(768).fill(0).join(',')}]`;
      await prisma.$executeRaw`
      INSERT INTO "KnowledgeChunk" ("public_id", "procedure_document_id", "page", "section", "content", "embedding", "is_active")
      VALUES (${chunkPublicId}::uuid, ${docVen.id}, 1, 'Paso 1', 'Confirmar compatibilidad antes de facturar.', ${zeroEmbedding}::vector, true)
    `;
    });

    afterAll(async () => {
      if (createdUserIds.length > 0) {
        await prisma.supervisedPractice.deleteMany({
          where: {
            OR: [
              { traineeUserId: { in: createdUserIds } },
              { supervisorUserId: { in: createdUserIds } },
            ],
          },
        });
      }
      if (createdDocIds.length > 0) {
        await prisma.knowledgeChunk.deleteMany({
          where: { procedureDocumentId: { in: createdDocIds } },
        });
        await prisma.procedureRoleAccess.deleteMany({
          where: { procedureDocumentId: { in: createdDocIds } },
        });
        await prisma.procedureDocument.deleteMany({
          where: { id: { in: createdDocIds } },
        });
      }
      if (createdUserIds.length > 0) {
        await prisma.assistantQuery.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
        await prisma.userRole.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
        await prisma.user.updateMany({
          where: { id: { in: createdUserIds } },
          data: { isActive: false },
        });
      }
      await app.close();
    });

    it('filters procedureDocuments and procedureDocument by user role and hides generic CRUD mutations', async () => {
      const LIST = `query($filter: ProcedureDocumentFilter) {
      procedureDocuments(filter: $filter) { id code title version publishedByName }
    }`;
      const DETAIL = `query($id: BigInt!) { procedureDocument(id: $id) { id code contentMarkdown } }`;

      // Customer without staff roles receives FORBIDDEN
      const cust = await gql(LIST, { filter: { code: s } }, customerToken);
      expect(cust.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

      // VENDEDOR sees ONLY TH-VEN, not TH-CAJ
      const venList = await gql(
        LIST,
        { filter: { code: s } },
        vendorToken,
      ).expect(200);
      expect(venList.body.errors).toBeUndefined();
      expect(
        venList.body.data.procedureDocuments.map(
          (d: { code: string }) => d.code,
        ),
      ).toEqual([`TH-VEN-${s}`]);

      // VENDEDOR can read TH-VEN detail, gets NOT_FOUND for TH-CAJ
      const venDetail = await gql(
        DETAIL,
        { id: String(vendorDocId) },
        vendorToken,
      ).expect(200);
      expect(venDetail.body.data.procedureDocument.contentMarkdown).toContain(
        'Confirmar compatibilidad',
      );

      const deniedDetail = await gql(
        DETAIL,
        { id: String(cashierDocId) },
        vendorToken,
      );
      expect(deniedDetail.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');

      // GERENTE (procedures.document.manage) sees both
      const mgrList = await gql(
        LIST,
        { filter: { code: s } },
        managerToken,
      ).expect(200);
      expect(
        mgrList.body.data.procedureDocuments
          .map((d: { code: string }) => d.code)
          .sort(),
      ).toEqual([`TH-CAJ-${s}`, `TH-VEN-${s}`]);

      // Generic CRUD mutation for ProcedureDocument is removed from schema
      const removedCrud = await gql(
        `mutation { deleteProcedureDocument(id: "${vendorDocId}") { id } }`,
        {},
        managerToken,
      );
      expect(removedCrud.body.errors?.[0]?.extensions?.code).toBe(
        'GRAPHQL_VALIDATION_FAILED',
      );
    });

    it('queries askProcedureAssistant with role-scoped documents and citations', async () => {
      const ASK = `query($text: String!) {
      askProcedureAssistant(text: $text) {
        queryPublicId
        status
        answer
        citations { code version section page knowledgeChunkPublicId }
      }
    }`;

      const res = await gql(
        ASK,
        { text: '¿Cómo facturo un repuesto?' },
        vendorToken,
      ).expect(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data.askProcedureAssistant).toMatchObject({
        status: 'ANSWER',
        answer: 'Sigue el paso 1 de la guía de ventas.',
        citations: [
          {
            code: `TH-VEN-${s}`,
            version: '1.0',
            section: 'Paso 1',
            page: 1,
            knowledgeChunkPublicId: chunkPublicId,
          },
        ],
      });
    });

    it('publishes, replaces a version, queries history, and records immutable supervised practices (TH-02)', async () => {
      const PUBLISH = `mutation($input: PublishProcedureDocumentInput!) {
      publishProcedureDocument(input: $input) {
        id publicId code title version isCurrent replacesDocumentId roleCodes
      }
    }`;
      const HISTORY = `query($code: String!) {
      procedureDocumentHistory(code: $code) { id code version isCurrent roleCodes }
    }`;
      const RECORD_PRACTICE = `mutation($input: RecordSupervisedPracticeInput!) {
      recordSupervisedPractice(input: $input) {
        id publicId traineeUserId supervisorUserId documentCode documentVersion result notes
      }
    }`;
      const LIST_PRACTICES = `query($traineeUserId: BigInt) {
      supervisedPractices(traineeUserId: $traineeUserId) { id traineeUserId documentCode result }
    }`;

      const pubCode = `TH02-${s}`;

      // VENDEDOR cannot publish
      const forbiddenPub = await gql(
        PUBLISH,
        {
          input: {
            code: pubCode,
            title: 'Intento no autorizado',
            docType: 'OPERATIONAL_PROCEDURE',
            contentMarkdown: '# No',
            version: '1.0',
            roleCodes: ['VENDEDOR'],
          },
        },
        vendorToken,
      );
      expect(forbiddenPub.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

      // GERENTE publishes v1.0 for VENDEDOR
      const v1Res = await gql(
        PUBLISH,
        {
          input: {
            code: pubCode,
            title: 'Guía de devoluciones',
            docType: 'OPERATIONAL_PROCEDURE',
            contentMarkdown: '# Devoluciones v1',
            version: '1.0',
            roleCodes: ['VENDEDOR'],
          },
        },
        managerToken,
      ).expect(200);
      expect(v1Res.body.errors).toBeUndefined();
      const v1Id = BigInt(v1Res.body.data.publishProcedureDocument.id);
      createdDocIds.push(v1Id);
      expect(v1Res.body.data.publishProcedureDocument).toMatchObject({
        code: pubCode,
        version: '1.0',
        isCurrent: true,
        roleCodes: ['VENDEDOR'],
      });

      // GERENTE replaces v1.0 with v2.0 (omitting roleCodes -> inherits VENDEDOR)
      const v2Res = await gql(
        PUBLISH,
        {
          input: {
            code: pubCode,
            title: 'Guía de devoluciones (actualizada)',
            docType: 'OPERATIONAL_PROCEDURE',
            contentMarkdown: '# Devoluciones v2',
            version: '2.0',
            replacesDocumentId: String(v1Id),
          },
        },
        managerToken,
      ).expect(200);
      expect(v2Res.body.errors).toBeUndefined();
      const v2Id = BigInt(v2Res.body.data.publishProcedureDocument.id);
      createdDocIds.push(v2Id);
      expect(v2Res.body.data.publishProcedureDocument).toMatchObject({
        code: pubCode,
        version: '2.0',
        isCurrent: true,
        roleCodes: ['VENDEDOR'],
      });

      // TH-01 list for VENDEDOR shows ONLY v2.0 (never v1.0)
      const venList = await gql(
        `query($filter: ProcedureDocumentFilter) { procedureDocuments(filter: $filter) { id version } }`,
        { filter: { code: pubCode } },
        vendorToken,
      ).expect(200);
      expect(venList.body.data.procedureDocuments).toEqual([
        { id: String(v2Id), version: '2.0' },
      ]);

      // History for GERENTE shows both versions (v2.0 current, v1.0 retired)
      const histRes = await gql(
        HISTORY,
        { code: pubCode },
        managerToken,
      ).expect(200);
      expect(
        histRes.body.data.procedureDocumentHistory.map(
          (h: { version: string; isCurrent: boolean }) => ({
            version: h.version,
            isCurrent: h.isCurrent,
          }),
        ),
      ).toEqual([
        { version: '2.0', isCurrent: true },
        { version: '1.0', isCurrent: false },
      ]);

      // Record supervised practice for VENDEDOR
      const vendorUserId = createdUserIds[0];
      const pracRes = await gql(
        RECORD_PRACTICE,
        {
          input: {
            publicId: randomUUID(),
            traineeUserId: String(vendorUserId),
            procedureDocumentId: String(v2Id),
            result: 'APPROVED',
            notes: 'Excelente dominio del procedimiento',
          },
        },
        managerToken,
      ).expect(200);
      expect(pracRes.body.errors).toBeUndefined();
      expect(pracRes.body.data.recordSupervisedPractice).toMatchObject({
        documentCode: pubCode,
        documentVersion: '2.0',
        result: 'APPROVED',
      });

      // VENDEDOR sees own practice
      const venPractices = await gql(LIST_PRACTICES, {}, vendorToken).expect(
        200,
      );
      expect(
        venPractices.body.data.supervisedPractices.some(
          (p: { documentCode: string }) => p.documentCode === pubCode,
        ),
      ).toBe(true);

      // No update/delete mutation exists for SupervisedPractice
      const noEdit = await gql(
        `mutation { deleteSupervisedPractice(id: "${pracRes.body.data.recordSupervisedPractice.id}") { id } }`,
        {},
        managerToken,
      );
      expect(noEdit.body.errors?.[0]?.extensions?.code).toBe(
        'GRAPHQL_VALIDATION_FAILED',
      );
    });
  },
);
