import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { findUncoveredRootCoordinates } from './../src/rbac/rbac.audit.js';
import { isPublicCoordinate } from './../src/rbac/public-routes.js';
import { RbacEngine } from './../src/rbac/rbac.engine.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { asUser } from './../src/rbac/testing/rbac-test.helpers.js';

describe('RBAC engine (e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const mockRbac = asUser([]);
  let token = '';
  const s = Date.now().toString(36);
  const username = `rbac-${s}`;

  const gql = async (query: string, bearer: string | false = token, lang?: string) => {
    let req = request(app.getHttpServer()).post('/graphql').send({ query });
    if (bearer) req = req.set('Authorization', `Bearer ${bearer}`);
    if (lang) req = req.set('x-lang', lang);
    const res = await req;
    return res.body as { data?: Record<string, any>; errors?: { message: string; extensions: Record<string, any> }[] };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(RbacService)
      .useValue(mockRbac)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const registered = await gql(
      `mutation { register(input: { username: "${username}", email: "${username}@example.test", fullName: "RBAC E2E", password: "clave-de-prueba-1" }) { accessToken } }`,
      false,
    );
    token = registered.data!.register.accessToken;
  });

  afterAll(async () => {
    const user = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (user) {
      await prisma.userSecurity.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  it('keeps centralized REST and GraphQL public routes accessible without a token', async () => {
    await request(app.getHttpServer()).get('/').expect(200);
    await request(app.getHttpServer()).get('/health').expect(200);
    await request(app.getHttpServer()).get('/ready').expect(200);

    const brands = await gql(`{ vehicleBrands { id name } }`, false);
    expect(brands.errors).toBeUndefined();
    expect(brands.data!.vehicleBrands).toBeDefined();
  });

  it('rejects unauthenticated protected queries with UNAUTHENTICATED', async () => {
    const res = await gql(`{ products(take: 1) { id } }`, false);
    expect(res.errors![0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('allows Query.me for any signed-in user regardless of permissions', async () => {
    mockRbac.set([]);
    const res = await gql(`{ me { username } }`);
    expect(res.errors).toBeUndefined();
    expect(res.data!.me.username).toBe(username);
  });

  it('denies missing permissions with FORBIDDEN, translated message, and required codes in dev', async () => {
    mockRbac.set([]);
    const res = await gql(`{ products(take: 1) { id } }`, token, 'es');
    expect(res.errors![0].message).toBe('No tienes permiso para realizar esta acción.');
    expect(res.errors![0].extensions).toMatchObject({
      code: 'FORBIDDEN',
      required: ['catalog.product.read'],
    });
  });

  it('enforces exact permissions, module wildcards (catalog.*), action wildcards (*.*.read), and ADMIN (*)', async () => {
    mockRbac.set(['catalog.product.read']);
    expect((await gql(`{ products(take: 1) { id } }`)).errors).toBeUndefined();
    expect((await gql(`{ priceLists(take: 1) { id } }`)).errors![0].extensions.code).toBe('FORBIDDEN');

    mockRbac.set(['catalog.*']);
    expect((await gql(`{ productCategories(take: 1) { id } }`)).errors).toBeUndefined();
    expect((await gql(`{ priceLists(take: 1) { id } }`)).errors![0].extensions.code).toBe('FORBIDDEN');

    mockRbac.set(['*.*.read']);
    expect((await gql(`{ priceLists(take: 1) { id } }`)).errors).toBeUndefined();
    expect(
      (await gql(`mutation { deleteProductCategory(id: "999999999") { id } }`)).errors![0].extensions.code,
    ).toBe('FORBIDDEN');

    mockRbac.set(['*']);
    expect((await gql(`{ priceLists(take: 1) { id } }`)).errors).toBeUndefined();
  });

  it('denies uncovered root operations by default (even with *)', async () => {
    mockRbac.set(['*']);
    // carBrands belongs to generated CRUD (covered in Phase 2) and has no rule yet in Phase 1.
    const res = await gql(`{ carBrands(take: 1) { id } }`);
    expect(res.errors![0].extensions.code).toBe('FORBIDDEN');
  });

  it('covers all hand-written root GraphQL coordinates (Auth, Stock, Catalog, PriceLists)', () => {
    const schemaHost = app.get(GraphQLSchemaHost);
    const engine = app.get(RbacEngine);
    const uncovered = new Set(
      findUncoveredRootCoordinates(schemaHost.schema, (coord) => isPublicCoordinate(coord) || engine.hasRule(coord)),
    );

    const handWritten = [
      'Mutation.register',
      'Mutation.login',
      'Query.me',
      'Query.searchByCode',
      'Query.searchByVehicle',
      'Query.vehicleBrands',
      'Query.vehicleModels',
      'Query.vehicleYears',
      'Query.productCategories',
      'Query.productCategoriesCount',
      'Query.productCategory',
      'Mutation.createProductCategory',
      'Mutation.updateProductCategory',
      'Mutation.deleteProductCategory',
      'Query.products',
      'Query.productsCount',
      'Query.product',
      'Mutation.createProduct',
      'Mutation.updateProduct',
      'Mutation.deleteProduct',
      'Query.productAlternateCodes',
      'Mutation.createProductAlternateCode',
      'Mutation.updateProductAlternateCode',
      'Mutation.deleteProductAlternateCode',
      'Query.productEquivalences',
      'Mutation.createProductEquivalence',
      'Mutation.updateProductEquivalence',
      'Mutation.deleteProductEquivalence',
      'Query.productCompatibilities',
      'Mutation.createProductCompatibility',
      'Mutation.updateProductCompatibility',
      'Mutation.deleteProductCompatibility',
      'Query.priceLists',
      'Query.priceListsCount',
      'Query.priceList',
      'Mutation.createPriceList',
      'Mutation.updatePriceList',
      'Mutation.deletePriceList',
      'Query.priceListRules',
      'Query.priceListRule',
      'Mutation.createPriceListRule',
      'Mutation.updatePriceListRule',
      'Mutation.deletePriceListRule',
    ];

    for (const coord of handWritten) {
      expect(uncovered.has(coord)).toBe(false);
    }
  });
});
