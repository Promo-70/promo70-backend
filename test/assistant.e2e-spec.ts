import { randomUUID } from 'node:crypto';
import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { ASSISTANT_GATEWAY } from './../src/assistant/assistant.gateway.js';
import { FakeAssistantGateway } from './../src/assistant/testing/fake-assistant.gateway.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';

// SE-02: the parts assistant with a fake gateway, against the Dev database.
describe('Assistant (e2e, SE-02)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `se02${Date.now().toString(36)}`;
  const tokens = { catalogo: '', vendedor: '' };
  const ids = {
    category: 0n,
    product: 0n,
    productPublicId: '',
    source: 0n,
    chunkPublicId: randomUUID(),
  };
  const gateway = new FakeAssistantGateway();

  type Body = {
    data?: Record<string, any>;
    errors?: { message: string; extensions: Record<string, any> }[];
  };
  const gql = async (
    query: string,
    variables: Record<string, unknown> = {},
    token: string | false = false,
  ) => {
    let req = request(app.getHttpServer())
      .post('/graphql')
      .send({ query, variables });
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return (await req).body as Body;
  };
  const ok = async (
    query: string,
    variables: Record<string, unknown> = {},
    token: string | false = false,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };
  const errorOf = async (
    query: string,
    variables: Record<string, unknown> = {},
    token: string | false = false,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeDefined();
    return body.errors![0].extensions;
  };

  async function signUpAs(name: string, roleCode: string) {
    const username = `${s}-${name}`;
    const res = await gql(
      `mutation($i: RegisterInput!) { register(input: $i) { accessToken } }`,
      {
        i: {
          username,
          email: `${username}@example.test`,
          fullName: username,
          password: 'clave-de-prueba-1',
        },
      },
      false,
    );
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
    return res.data!.register.accessToken as string;
  }

  const ASK = `query($i: AskAssistantInput!) {
    askAssistant(input: $i) {
      queryId status clarification message lowConfidence fallback fallbackOperations
      candidates { confidence suggestion product { id oemCode name } sources { title version page section } }
    }
  }`;
  const CONFIRM = `mutation($q: ID!, $p: ID!) { confirmAssistantCandidate(queryId: $q, productId: $p) { queryId productId confirmed } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(ASSISTANT_GATEWAY)
      .useValue(gateway)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    tokens.catalogo = await signUpAs('catalogo', 'CATALOGO');
    tokens.vendedor = await signUpAs('vendedor', 'VENDEDOR');
    const uploader = await prisma.user.findUniqueOrThrow({
      where: { username: `${s}-catalogo` },
      select: { id: true },
    });
    const [unit, manufacturer] = await Promise.all([
      prisma.unitMeasure.findFirstOrThrow({ select: { id: true } }),
      prisma.manufacturer.findFirstOrThrow({ select: { id: true } }),
    ]);
    ids.category = (
      await prisma.productCategory.create({
        data: { name: `Asistente ${s}`, slug: `asistente-${s}` },
      })
    ).id;
    const product = await prisma.product.create({
      data: {
        categoryId: ids.category,
        unitMeasureId: unit.id,
        manufacturerId: manufacturer.id,
        oemCode: `${s}P`,
        internalSku: `${s}-P`,
        name: `Pastilla ${s}`,
        priceUsd: '20',
      },
    });
    ids.product = product.id;
    ids.productPublicId = product.publicId;
    ids.source = (
      await prisma.technicalSource.create({
        data: {
          title: `Catálogo ${s}`,
          sourceType: 'SUPPLIER_CATALOG',
          version: '2026',
          uploadedBy: uploader.id,
          publishedBy: uploader.id,
          publishedAt: new Date(),
          controlQueriesPassed: true,
          isActive: true,
        },
      })
    ).id;
    await prisma.$executeRaw`
      INSERT INTO "KnowledgeChunk" (public_id, technical_source_id, page, section, content, embedding)
      VALUES (${ids.chunkPublicId}::uuid, ${ids.source}, 42, 'Frenos delanteros', 'Pastillas para Corolla 2008', array_fill(0.0::real, ARRAY[768])::vector)`;
  }, 120_000);

  afterAll(async () => {
    if (prisma) {
      const userIds = (
        await prisma.user.findMany({
          where: { username: { startsWith: `${s}-` } },
          select: { id: true },
        })
      ).map((u) => u.id);
      await prisma.assistantQuery.deleteMany({
        where: { inputText: { startsWith: s } },
      });
      await prisma.$executeRaw`DELETE FROM "KnowledgeChunk" WHERE public_id = ${ids.chunkPublicId}::uuid`;
      if (ids.source)
        await prisma.technicalSource.deleteMany({ where: { id: ids.source } });
      if (ids.product)
        await prisma.product.deleteMany({ where: { id: ids.product } });
      if (ids.category)
        await prisma.productCategory.deleteMany({
          where: { id: ids.category },
        });
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSecurity.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app?.close();
  }, 120_000);

  it('a visitor asks: candidate checked against the catalog with its source; the question is stored', async () => {
    gateway.next = {
      status: 'ANSWER',
      interpretation: { category: 'frenos', year: 2008 },
      candidates: [
        {
          productPublicId: ids.productPublicId,
          confidence: 0.83,
          chunks: [{ knowledgeChunkPublicId: ids.chunkPublicId }],
        },
        {
          productPublicId: randomUUID(),
          confidence: 0.95,
          chunks: [{ knowledgeChunkPublicId: ids.chunkPublicId }],
        },
      ],
    };
    const { askAssistant } = await ok(ASK, {
      i: { text: `${s} pastillas delanteras corolla 2008` },
    });
    expect(askAssistant).toMatchObject({
      status: 'ANSWER',
      lowConfidence: false,
      fallback: false,
    });
    expect(askAssistant.candidates).toEqual([
      {
        confidence: 0.83,
        suggestion: true,
        product: {
          id: ids.productPublicId,
          oemCode: `${s}P`,
          name: `Pastilla ${s}`,
        },
        sources: [
          {
            title: `Catálogo ${s}`,
            version: '2026',
            page: 42,
            section: 'Frenos delanteros',
          },
        ],
      },
    ]);
    const row = await prisma.assistantQuery.findUniqueOrThrow({
      where: { publicId: askAssistant.queryId },
    });
    expect(row).toMatchObject({
      userId: null,
      channel: 'WEB',
      inputType: 'TEXT',
      status: 'ANSWER',
      chosenProductId: null,
    });
    expect(row.traceId).toBeTruthy();
    expect(row.responseMs).not.toBeNull();

    expect(
      (await ok(CONFIRM, { q: askAssistant.queryId, p: ids.productPublicId }))
        .confirmAssistantCandidate,
    ).toEqual({
      queryId: askAssistant.queryId,
      productId: ids.productPublicId,
      confirmed: true,
    });
    expect(
      (
        await prisma.assistantQuery.findUniqueOrThrow({
          where: { publicId: askAssistant.queryId },
        })
      ).chosenProductId,
    ).toBe(ids.product);
  });

  it('a retired source is never cited; with nothing left the assistant abstains', async () => {
    await prisma.technicalSource.update({
      where: { id: ids.source },
      data: { retiredAt: new Date() },
    });
    try {
      gateway.next = {
        status: 'ANSWER',
        interpretation: {},
        candidates: [
          {
            productPublicId: ids.productPublicId,
            confidence: 0.9,
            chunks: [{ knowledgeChunkPublicId: ids.chunkPublicId }],
          },
        ],
      };
      const { askAssistant } = await ok(ASK, { i: { text: `${s} pastillas` } });
      expect(askAssistant).toMatchObject({ status: 'ABSTAIN', candidates: [] });
      expect(askAssistant.message).toBeTruthy();
    } finally {
      await prisma.technicalSource.update({
        where: { id: ids.source },
        data: { retiredAt: null },
      });
    }
  });

  it('the assistant down: fallback to the conventional search, never a technical error', async () => {
    gateway.next = new Error('model server unreachable');
    const { askAssistant } = await ok(ASK, { i: { text: `${s} bujías` } });
    expect(askAssistant).toMatchObject({
      status: 'ABSTAIN',
      fallback: true,
      fallbackOperations: ['searchByCode', 'searchByVehicle'],
      candidates: [],
    });
  });

  it('staff review needs assistant.query.read', async () => {
    const LIST = `{ assistantQueries(take: 500) { publicId status inputText } }`;
    expect((await errorOf(LIST)).code).toBe('UNAUTHENTICATED');
    expect((await errorOf(LIST, {}, tokens.vendedor)).code).toBe('FORBIDDEN');
    const { assistantQueries } = await ok(LIST, {}, tokens.catalogo);
    expect(
      assistantQueries.filter((q: { inputText: string }) =>
        q.inputText.startsWith(s),
      ),
    ).toHaveLength(3);
  });
});
