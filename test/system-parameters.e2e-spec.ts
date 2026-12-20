import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { SystemParameterService } from './../src/system-parameters/system-parameters.service.js';

// PL-17: business parameters and the warranty coverage of a category.
describe('Business parameters (e2e, PL-17)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `pl17${Date.now().toString(36)}`;
  const tokens = { gerente: '', catalogo: '', vendedor: '' };
  let gerenteId = 0n;
  let categoryId = 0n;
  let original = '';

  type Body = {
    data?: Record<string, any>;
    errors?: { message: string; extensions: Record<string, any> }[];
  };
  const gql = async (
    query: string,
    variables: Record<string, unknown> = {},
    token: string | false = tokens.gerente,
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
    token: string | false = tokens.gerente,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };
  const errorOf = async (
    query: string,
    variables: Record<string, unknown> = {},
    token: string | false = tokens.gerente,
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
    return { token: res.data!.register.accessToken as string, id: user.id };
  }

  const UPDATE = `mutation($i: UpdateSystemParameterInput!) { updateSystemParameter(input: $i) { paramKey paramValue dataType updatedBy } }`;
  const UPDATE_CATEGORY = `mutation($id: BigInt!, $d: ProductCategoryUpdateInput!) { updateProductCategory(id: $id, data: $d) { warrantyCoverageDays name } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const gerente = await signUpAs('gerente', 'GERENTE');
    tokens.gerente = gerente.token;
    gerenteId = gerente.id;
    tokens.catalogo = (await signUpAs('catalogo', 'CATALOGO')).token;
    tokens.vendedor = (await signUpAs('vendedor', 'VENDEDOR')).token;
    original = (
      await prisma.systemParameter.findUniqueOrThrow({
        where: { paramKey: 'QUOTE_VALIDITY_DAYS' },
      })
    ).paramValue;
    categoryId = (
      await prisma.productCategory.create({
        data: { name: `Garantía ${s}`, slug: `garantia-${s}` },
      })
    ).id;
  }, 120_000);

  afterAll(async () => {
    if (prisma) {
      // Shared database: put the value back as it was
      if (original)
        await prisma.systemParameter.update({
          where: { paramKey: 'QUOTE_VALIDITY_DAYS' },
          data: { paramValue: original },
        });
      if (categoryId)
        await prisma.productCategory.deleteMany({ where: { id: categoryId } });
      const userIds = (
        await prisma.user.findMany({
          where: { username: { startsWith: `${s}-` } },
          select: { id: true },
        })
      ).map((u) => u.id);
      await prisma.systemParameter.updateMany({
        where: { updatedBy: { in: userIds } },
        data: { updatedBy: null },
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

  it('the catalog keys are listed with type and description; the generic CRUD is gone', async () => {
    const { systemParameters } = await ok(
      `{ systemParameters { paramKey dataType description } }`,
    );
    expect(
      systemParameters.map((p: { paramKey: string }) => p.paramKey),
    ).toEqual(
      expect.arrayContaining([
        'QUOTE_VALIDITY_DAYS',
        'RESERVATION_TTL_MINUTES',
        'CASH_DIFF_TOLERANCE_USD',
        'CASH_DIFF_TOLERANCE_VES',
        'BUSINESS_CONTACT_INFO',
        'OFFLINE_MAX_TTL_HOURS',
      ]),
    );
    for (const op of ['createSystemParameter', 'deleteSystemParameter']) {
      expect(
        (await gql(`mutation { ${op}(id: 1) { id } }`)).errors?.[0].extensions
          .code,
      ).toBe('GRAPHQL_VALIDATION_FAILED');
    }
  });

  it('without a token UNAUTHENTICATED; VENDEDOR and CATALOGO FORBIDDEN', async () => {
    const input = {
      i: { key: 'QUOTE_VALIDITY_DAYS', value: '20', reason: 'prueba' },
    };
    expect((await errorOf(UPDATE, input, false)).code).toBe('UNAUTHENTICATED');
    expect((await errorOf(UPDATE, input, tokens.vendedor)).code).toBe(
      'FORBIDDEN',
    );
    expect((await errorOf(UPDATE, input, tokens.catalogo)).code).toBe(
      'FORBIDDEN',
    );
    expect(
      (await errorOf(`{ systemParameters { paramKey } }`, {}, tokens.vendedor))
        .code,
    ).toBe('FORBIDDEN');
  });

  it('GERENTE changes a value: validated, audited with old and new value and the reason, read by services', async () => {
    expect(
      await errorOf(UPDATE, {
        i: { key: 'QUOTE_VALIDITY_DAYS', value: '0', reason: 'x' },
      }),
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'value', reason: 'INVALID' },
    });
    expect(
      await errorOf(UPDATE, { i: { key: 'NEW_KEY', value: '1', reason: 'x' } }),
    ).toMatchObject({ code: 'VAL-001', details: { field: 'key' } });
    expect(
      await errorOf(UPDATE, {
        i: { key: 'QUOTE_VALIDITY_DAYS', value: '20', reason: ' ' },
      }),
    ).toMatchObject({ details: { field: 'reason', reason: 'REQUIRED' } });

    const next = original === '21' ? '22' : '21';
    const { updateSystemParameter } = await ok(UPDATE, {
      i: {
        key: 'QUOTE_VALIDITY_DAYS',
        value: next,
        reason: 'Política de diciembre',
      },
    });
    expect(updateSystemParameter).toEqual({
      paramKey: 'QUOTE_VALIDITY_DAYS',
      paramValue: next,
      dataType: 'INT',
      updatedBy: String(gerenteId),
    });
    await expect(
      app.get(SystemParameterService).get('QUOTE_VALIDITY_DAYS'),
    ).resolves.toBe(Number(next));

    const entry = await prisma.auditLog.findFirstOrThrow({
      where: { entityName: 'SystemParameter', userId: gerenteId },
    });
    expect(entry).toMatchObject({
      action: 'UPDATE',
      reason: 'Política de diciembre',
    });
    expect(entry.oldValues).toMatchObject({ paramValue: original });
    expect(entry.newValues).toMatchObject({ paramValue: next });
  });

  it('the warranty coverage of a category: CATALOGO cannot change it, GERENTE can (validated and audited)', async () => {
    const id = String(categoryId);
    expect(
      await errorOf(
        UPDATE_CATEGORY,
        { id, d: { warrantyCoverageDays: 90 } },
        tokens.catalogo,
      ),
    ).toMatchObject({
      code: 'FORBIDDEN',
      field: 'warrantyCoverageDays',
    });
    // CATALOGO still edits the rest of the category
    expect(
      (
        await ok(
          UPDATE_CATEGORY,
          { id, d: { name: `Garantía ${s} 2`, warrantyCoverageDays: 30 } },
          tokens.catalogo,
        )
      ).updateProductCategory,
    ).toEqual({
      warrantyCoverageDays: 30,
      name: `Garantía ${s} 2`,
    });
    expect(
      await errorOf(UPDATE_CATEGORY, { id, d: { warrantyCoverageDays: -1 } }),
    ).toMatchObject({ code: 'VAL-001' });
    expect(
      (await ok(UPDATE_CATEGORY, { id, d: { warrantyCoverageDays: 90 } }))
        .updateProductCategory.warrantyCoverageDays,
    ).toBe(90);
    const category = await prisma.productCategory.findUniqueOrThrow({
      where: { id: categoryId },
      select: { publicId: true },
    });
    const entry = await prisma.auditLog.findFirstOrThrow({
      where: { entityPublicId: category.publicId, userId: gerenteId },
    });
    expect(entry.oldValues).toMatchObject({ warrantyCoverageDays: 30 });
    expect(entry.newValues).toMatchObject({ warrantyCoverageDays: 90 });
  });
});
