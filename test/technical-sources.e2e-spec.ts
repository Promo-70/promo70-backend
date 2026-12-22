import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { InMemoryDisk, STORAGE_MODULE_OPTIONS } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import {
  SOURCE_DISK,
  SOURCE_SIGNER_DISK,
} from './../src/storage/storage.options.js';
import {
  SOURCE_INGESTION_GATEWAY,
  type SourceIngestionGateway,
} from './../src/technical-sources/source-ingestion.gateway.js';
import { registerVerifiedUser, deleteUsersWithPartners } from './helpers/auth-e2e.helper.js';

// SE-04: upload, control queries and publication of technical sources against the Dev database,
// with files in memory and a fake indexing gateway (the real one belongs to the AI team).
describe('Technical sources (e2e, SE-04)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `se04${Date.now().toString(36)}`;
  const tokens = { catalogo: '', gerente: '', vendedor: '' };
  const userIds = { catalogo: 0n };
  const disk = new InMemoryDisk({
    signedUrls: {
      baseUrl: 'http://localhost:3000/files',
      keys: ['e2e-signing-key-'.repeat(3)],
    },
  });
  /** Questions "Q1".."Q20": the first `passing` find their reference first, the rest find nothing. */
  let passing = 20;
  const gateway: SourceIngestionGateway = {
    embeddingModel: 'fake-embeddings-e2e',
    ingest: () => Promise.resolve(),
    search: (question) => {
      const n = Number(question.replace(/^Q/, ''));
      return Promise.resolve([
        { reference: n <= passing ? `REF-${n}` : 'OTRA', productId: null },
        { reference: 'OTRA-2', productId: null },
      ]);
    },
  };
  const PDF = Buffer.from(
    '%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
  );

  type Body = {
    data?: Record<string, any>;
    errors?: { message: string; extensions: Record<string, any> }[];
  };
  const gql = async (
    query: string,
    variables: Record<string, unknown>,
    token: string | false,
  ) => {
    let req = request(app.getHttpServer())
      .post('/graphql')
      .send({ query, variables });
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return (await req).body as Body;
  };
  const ok = async (
    query: string,
    variables: Record<string, unknown>,
    token: string,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };
  const errorOf = async (
    query: string,
    variables: Record<string, unknown>,
    token: string | false,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeDefined();
    return body.errors![0].extensions;
  };

  async function signUpAs(name: string, roleCode: string) {
    const username = `${s}-${name}`;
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

  const REQUEST = `mutation($n: Int) { requestTechnicalSourceUpload(contentLength: $n) { fileKey url method headers } }`;
  const UPLOAD = `mutation($i: UploadTechnicalSourceInput!) { uploadTechnicalSource(input: $i) { id title version isActive uploadedBy fileUrl replacesSourceId } }`;
  const RUN = `mutation($id: BigInt!) { runControlQueries(technicalSourceId: $id) { total passed canPublish embeddingModel runs { hitRank passed } } }`;
  const PUBLISH = `mutation($id: BigInt!) { publishTechnicalSource(technicalSourceId: $id) { id isActive controlQueriesPassed publishedBy publishedAt } }`;

  /** Requests a ticket, "PUTs" the bytes (straight into the in-memory disk) and uploads the source. */
  async function upload(
    body: Buffer,
    values: Record<string, unknown>,
    token = tokens.catalogo,
  ) {
    const ticket = (await ok(REQUEST, { n: Math.max(body.length, 1) }, token))
      .requestTechnicalSourceUpload;
    await disk.put(ticket.fileKey, body);
    return gql(
      UPLOAD,
      {
        i: {
          fileKey: ticket.fileKey,
          sourceType: 'SUPPLIER_CATALOG',
          ...values,
        },
      },
      token,
    );
  }

  async function addControlQueries(sourceId: bigint) {
    await prisma.controlQuery.createMany({
      data: Array.from({ length: 20 }, (_, i) => ({
        technicalSourceId: sourceId,
        question: `Q${i + 1}`,
        expectedReference: `REF-${i + 1}`,
        createdBy: userIds.catalogo,
      })),
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(STORAGE_MODULE_OPTIONS)
      .useValue({
        default: SOURCE_DISK,
        disks: { [SOURCE_DISK]: disk, [SOURCE_SIGNER_DISK]: disk },
      })
      .overrideProvider(SOURCE_INGESTION_GATEWAY)
      .useValue(gateway)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const catalogo = await signUpAs('catalogo', 'CATALOGO');
    tokens.catalogo = catalogo.token;
    userIds.catalogo = catalogo.id;
    tokens.gerente = (await signUpAs('gerente', 'GERENTE')).token;
    tokens.vendedor = (await signUpAs('vendedor', 'VENDEDOR')).token;
  }, 120_000);

  afterAll(async () => {
    if (prisma) {
      const users = (
        await prisma.user.findMany({
          where: { username: { startsWith: `${s}-` } },
          select: { id: true },
        })
      ).map((u) => u.id);
      const sources = (
        await prisma.technicalSource.findMany({
          where: { uploadedBy: { in: users } },
          select: { id: true },
        })
      ).map((x) => x.id);
      await prisma.controlQueryRun.deleteMany({
        where: { technicalSourceId: { in: sources } },
      });
      await prisma.controlQuery.deleteMany({
        where: { technicalSourceId: { in: sources } },
      });
      await prisma.knowledgeChunk.deleteMany({
        where: { technicalSourceId: { in: sources } },
      });
      // Replacements point at the sources they replace: delete them first.
      await prisma.technicalSource.deleteMany({
        where: { id: { in: sources }, replacesSourceId: { not: null } },
      });
      await prisma.technicalSource.deleteMany({
        where: { id: { in: sources } },
      });
      await prisma.auditLog.deleteMany({ where: { userId: { in: users } } });
      await prisma.userRole.deleteMany({ where: { userId: { in: users } } });
      await prisma.userSecurity.deleteMany({
        where: { userId: { in: users } },
      });
      await deleteUsersWithPartners(prisma, users);
    }
    await app?.close();
  }, 120_000);

  it('upload: a PDF becomes an inactive source with its uploader; others are refused without a row', async () => {
    const body = await upload(PDF, { title: `Catálogo ${s}`, version: '1' });
    expect(body.errors).toBeUndefined();
    const source = body.data!.uploadTechnicalSource;
    expect(source).toMatchObject({
      isActive: false,
      uploadedBy: String(userIds.catalogo),
    });
    expect(disk.keys()).toContain(source.fileUrl);
    const audit = await prisma.auditLog.findFirst({
      where: {
        entityName: 'TechnicalSource',
        action: 'CREATE',
        userId: userIds.catalogo,
      },
    });
    expect(audit).not.toBeNull();

    const zip = await upload(Buffer.from('PK\u0003\u0004 not a pdf'), {
      title: `Zip ${s}`,
      version: '1',
    });
    expect(zip.errors![0].extensions).toMatchObject({
      code: 'VAL-001',
      details: { field: 'file', reason: 'INVALID' },
    });
    expect(
      await prisma.technicalSource.count({ where: { title: `Zip ${s}` } }),
    ).toBe(0);

    const repeated = await upload(PDF, {
      title: `Catálogo ${s}`,
      version: '1',
    });
    expect(repeated.errors![0].extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'version' },
    });

    expect((await errorOf(REQUEST, { n: 10 }, tokens.vendedor)).code).toBe(
      'FORBIDDEN',
    );
  });

  it('control and publication: 17 of 20 stays inactive, 18 of 20 publishes; only with the publish permission', async () => {
    const created = (await upload(PDF, { title: `Manual ${s}`, version: '1' }))
      .data!.uploadTechnicalSource;
    const id = created.id as string;
    await addControlQueries(BigInt(id));

    passing = 17;
    const failed = (await ok(RUN, { id }, tokens.catalogo)).runControlQueries;
    expect(failed).toMatchObject({
      total: 20,
      passed: 17,
      canPublish: false,
      embeddingModel: 'fake-embeddings-e2e',
    });
    expect((await errorOf(PUBLISH, { id }, tokens.gerente)).code).toBe(
      'CONFLICT',
    );
    expect(
      (
        await prisma.technicalSource.findUniqueOrThrow({
          where: { id: BigInt(id) },
        })
      ).isActive,
    ).toBe(false);

    passing = 18;
    expect(
      (await ok(RUN, { id }, tokens.catalogo)).runControlQueries.canPublish,
    ).toBe(true);
    expect(
      await prisma.controlQueryRun.count({
        where: { technicalSourceId: BigInt(id) },
      }),
    ).toBe(40);

    expect((await errorOf(PUBLISH, { id }, tokens.vendedor)).code).toBe(
      'FORBIDDEN',
    );
    const published = (await ok(PUBLISH, { id }, tokens.gerente))
      .publishTechnicalSource;
    expect(published).toMatchObject({
      isActive: true,
      controlQueriesPassed: true,
    });
    expect(published.publishedAt).toBeTruthy();
  });

  it('replacement: publishing the new version retires the old one and its fragments, keeping the row', async () => {
    const old = (await upload(PDF, { title: `Guía ${s}`, version: '1' })).data!
      .uploadTechnicalSource;
    await addControlQueries(BigInt(old.id));
    passing = 20;
    await ok(RUN, { id: old.id }, tokens.catalogo);
    await ok(PUBLISH, { id: old.id }, tokens.catalogo);
    await prisma.$executeRaw`
      INSERT INTO "KnowledgeChunk" (public_id, technical_source_id, page, section, content, embedding)
      VALUES (gen_random_uuid(), ${BigInt(old.id)}, 1, 'Frenos', 'Pastillas', array_fill(0.0::real, ARRAY[768])::vector)`;

    const next = (
      await upload(PDF, {
        title: `Guía ${s}`,
        version: '2',
        replacesSourceId: old.id,
      })
    ).data!.uploadTechnicalSource;
    expect(next.replacesSourceId).toBe(old.id);
    expect(
      await prisma.controlQuery.count({
        where: { technicalSourceId: BigInt(next.id) },
      }),
    ).toBe(20);

    await ok(RUN, { id: next.id }, tokens.catalogo);
    await ok(PUBLISH, { id: next.id }, tokens.catalogo);

    const retired = await prisma.technicalSource.findUniqueOrThrow({
      where: { id: BigInt(old.id) },
    });
    expect(retired.isActive).toBe(false);
    expect(retired.retiredAt).not.toBeNull();
    expect(
      await prisma.knowledgeChunk.count({
        where: { technicalSourceId: BigInt(old.id), isActive: true },
      }),
    ).toBe(0);
  });

  it('the generic TechnicalSource CRUD is no longer in the schema', async () => {
    const body = await gql(
      `mutation { createTechnicalSource(data: { title: "x" }) { id } }`,
      {},
      tokens.gerente,
    );
    expect(body.errors?.[0].extensions.code).toBe('GRAPHQL_VALIDATION_FAILED');
  });
});
