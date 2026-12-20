import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';

// Runs against the database in DATABASE_URL (Dev) and deletes everything it creates.
describe('Catalog and price lists (e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let token: string;
  const s = Date.now().toString(36);
  const fixtures = { unitMeasureId: '', manufacturerId: '', technicalSourceId: '', carId: '' };
  const created = { categories: [] as string[], products: [] as string[], lists: [] as string[] };

  const gql = async (query: string, variables: Record<string, unknown> = {}, auth = true) => {
    const req = request(app.getHttpServer()).post('/graphql').send({ query, variables });
    const res = await (auth ? req.set('Authorization', `Bearer ${token}`) : req);
    return res.body as { data?: Record<string, any>; errors?: { message: string; extensions: Record<string, any> }[] };
  };
  const ok = async (query: string, variables: Record<string, unknown> = {}) => {
    const body = await gql(query, variables);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };
  const errorOf = async (query: string, variables: Record<string, unknown> = {}, auth = true) => {
    const body = await gql(query, variables, auth);
    expect(body.errors).toBeDefined();
    return body.errors![0].extensions;
  };

  const CREATE_CATEGORY = `mutation($d: ProductCategoryCreateInput!) { createProductCategory(data: $d) { id slug parentId } }`;
  const UPDATE_CATEGORY = `mutation($id: BigInt!, $d: ProductCategoryUpdateInput!) { updateProductCategory(id: $id, data: $d) { id } }`;
  const CREATE_PRODUCT = `mutation($d: ProductCreateInput!) { createProduct(data: $d) { id oemCode internalSku priceUsd fitmentType } }`;
  const UPDATE_PRODUCT = `mutation($id: BigInt!, $d: ProductUpdateInput!) { updateProduct(id: $id, data: $d) { id name priceUsd } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const [unit, manufacturer, source, car] = await Promise.all([
      prisma.unitMeasure.findFirstOrThrow({ select: { id: true } }),
      prisma.manufacturer.findFirstOrThrow({ select: { id: true } }),
      prisma.technicalSource.findFirstOrThrow({ where: { isActive: true }, select: { id: true } }),
      prisma.car.findFirstOrThrow({ select: { id: true } }),
    ]);
    Object.assign(fixtures, {
      unitMeasureId: String(unit.id),
      manufacturerId: String(manufacturer.id),
      technicalSourceId: String(source.id), carId: String(car.id) });

    const registered = await gql(
      `mutation($i: RegisterInput!) { register(input: $i) { accessToken } }`,
      { i: { username: `cat-${s}`, email: `cat-${s}@example.test`, fullName: 'Catalog E2E', password: 'clave-de-prueba-1' } },
      false,
    );
    token = registered.data!.register.accessToken;

    // Assign ADMIN (*) role so the test exercises real SQL RBAC permissions.
    const wildcard = await prisma.permission.upsert({
      where: { code: '*' },
      update: {},
      create: { code: '*', module: 'system', description: 'Full access' },
    });
    const adminRole = await prisma.role.upsert({
      where: { code: 'ADMIN' },
      update: { isActive: true },
      create: { code: 'ADMIN', name: 'Administrador', isActive: true },
    });
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: adminRole.id, permissionId: wildcard.id } },
      update: {},
      create: { roleId: adminRole.id, permissionId: wildcard.id },
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { username: `cat-${s}` }, select: { id: true, publicId: true } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: adminRole.id } });
    await app.get(RbacService).invalidateUser(user.publicId);
  });

  afterAll(async () => {
    const ids = (list: string[]) => list.map(BigInt);
    await prisma.priceList.deleteMany({ where: { id: { in: ids(created.lists) } } });
    const products = ids(created.products);
    await prisma.productCompatibility.deleteMany({ where: { productId: { in: products } } });
    await prisma.productEquivalence.deleteMany({ where: { OR: [{ productId: { in: products } }, { equivalentProductId: { in: products } }] } });
    await prisma.productAlternateCode.deleteMany({ where: { productId: { in: products } } });
    await prisma.product.deleteMany({ where: { id: { in: products } } });
    for (const id of [...created.categories].reverse()) await prisma.productCategory.deleteMany({ where: { id: BigInt(id) } });
    const user = await prisma.user.findUnique({ where: { username: `cat-${s}` }, select: { id: true } });
    if (user) {
      await prisma.userRole.deleteMany({ where: { userId: user.id } });
      await prisma.userSecurity.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  it('manages categories, products and their links', async () => {
    // Categories: slug built from the parent, sibling names unique, no cycles
    const root = (await ok(CREATE_CATEGORY, { d: { name: `Sistema E2E ${s}` } })).createProductCategory;
    created.categories.push(root.id);
    expect(root.slug).toBe(`sistema-e2e-${s}`);
    const child = (
      await ok(CREATE_CATEGORY, { d: { parentId: root.id, name: 'Pastillas de freno', determinantVariableName: 'Posición' } })
    ).createProductCategory;
    created.categories.push(child.id);
    expect(child.slug).toBe(`sistema-e2e-${s}/pastillas-de-freno`);
    expect(await errorOf(CREATE_CATEGORY, { d: { parentId: root.id, name: 'pastillas de FRENO', slug: `otro-${s}` } })).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'name' },
    });
    expect(await errorOf(UPDATE_CATEGORY, { id: root.id, d: { parentId: child.id } })).toMatchObject({
      code: 'VAL-001',
      details: { field: 'parentId' },
    });
    expect((await ok(`query($f: ProductCategoryFilter) { productCategoriesCount(filter: $f) }`, { f: { parentId: root.id } })).productCategoriesCount).toBe(1);

    // Products
    const base = { categoryId: child.id, unitMeasureId: fixtures.unitMeasureId, manufacturerId: fixtures.manufacturerId, priceUsd: '25.50' };
    const product = (
      await ok(CREATE_PRODUCT, { d: { ...base, oemCode: ` e2e-oem-${s} `, internalSku: `e2e-a-${s}`, name: 'Pastilla E2E A' } })
    ).createProduct;
    created.products.push(product.id);
    expect(product).toMatchObject({ oemCode: `E2E-OEM-${s}`.toUpperCase(), internalSku: `E2E-A-${s}`.toUpperCase(), priceUsd: '25.5', fitmentType: 'SPECIFIC' });
    const other = (
      await ok(CREATE_PRODUCT, { d: { ...base, oemCode: `e2e-oem2-${s}`, internalSku: `e2e-b-${s}`, name: 'Pastilla E2E B' } })
    ).createProduct;
    created.products.push(other.id);
    expect(await errorOf(CREATE_PRODUCT, { d: { ...base, oemCode: 'X', internalSku: `E2E-A-${s}`, name: 'Dup' } })).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'internalSku' },
    });
    expect(await errorOf(CREATE_PRODUCT, { d: { ...base, categoryId: '999999999', oemCode: 'X', internalSku: `e2e-c-${s}`, name: 'X' } })).toMatchObject({
      code: 'VAL-001',
      details: { field: 'categoryId', reason: 'INVALID' },
    });
    expect(await errorOf(CREATE_PRODUCT, { d: { ...base, manufacturerId: '999999999', oemCode: 'X', internalSku: `e2e-d-${s}`, name: 'X' } })).toMatchObject({
      code: 'VAL-001',
      details: { field: 'manufacturerId', reason: 'INVALID' },
    });
    expect(
      (await ok(`query($f: ProductFilter) { productsCount(filter: $f) }`, { f: { manufacturerId: fixtures.manufacturerId, search: `e2e-oem-${s}` } }))
        .productsCount,
    ).toBe(1);
    expect((await ok(UPDATE_PRODUCT, { id: product.id, d: { name: 'Pastilla E2E A+', priceUsd: '30' } })).updateProduct).toMatchObject({
      name: 'Pastilla E2E A+',
      priceUsd: '30',
    });

    // Alternate codes: need a token (author), cannot repeat the OEM code
    const ALT = `mutation($d: ProductAlternateCodeCreateInput!) { createProductAlternateCode(data: $d) { id alternateCode } }`;
    const altInput = { productId: product.id, alternateCode: `alt ${s}`, brandReference: 'TRW', technicalSourceId: fixtures.technicalSourceId };
    expect((await errorOf(ALT, { d: altInput }, false)).code).toBe('UNAUTHENTICATED');
    expect((await ok(ALT, { d: altInput })).createProductAlternateCode.alternateCode).toBe(`ALT ${s}`.toUpperCase());
    expect(await errorOf(ALT, { d: { ...altInput, alternateCode: `e2e oem ${s}` } })).toMatchObject({ details: { field: 'alternateCode', reason: 'INVALID' } });
    expect(await errorOf(ALT, { d: altInput })).toMatchObject({ code: 'CONFLICT' });

    // Equivalences: the reverse of a bidirectional one already exists
    const EQ = `mutation($d: ProductEquivalenceCreateInput!) { createProductEquivalence(data: $d) { id isBidirectional } }`;
    await ok(EQ, { d: { productId: product.id, equivalentProductId: other.id, technicalSourceId: fixtures.technicalSourceId } });
    expect(await errorOf(EQ, { d: { productId: other.id, equivalentProductId: product.id, technicalSourceId: fixtures.technicalSourceId } })).toMatchObject({
      code: 'CONFLICT',
    });
    expect((await ok(`query($p: BigInt!) { productEquivalences(productId: $p) { id } }`, { p: other.id })).productEquivalences).toHaveLength(1);

    // Compatibilities: the category requires the determinant value; a product with them cannot become universal
    const COMPAT = `mutation($d: ProductCompatibilityCreateInput!) { createProductCompatibility(data: $d) { id determinantVariableValue } }`;
    const compat = { productId: product.id, carId: fixtures.carId, technicalSourceId: fixtures.technicalSourceId };
    expect(await errorOf(COMPAT, { d: compat })).toMatchObject({ details: { field: 'determinantVariableValue', reason: 'REQUIRED' } });
    expect((await ok(COMPAT, { d: { ...compat, determinantVariableValue: 'Delantera' } })).createProductCompatibility.determinantVariableValue).toBe('Delantera');
    expect(await errorOf(UPDATE_PRODUCT, { id: product.id, d: { fitmentType: 'UNIVERSAL' } })).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'fitmentType' },
    });

    // A category in use cannot be deleted
    expect((await errorOf(`mutation($id: BigInt!) { deleteProductCategory(id: $id) { id } }`, { id: child.id })).code).toBe('FOREIGN_KEY');
  });

  it('manages price lists and their rules', async () => {
    const list = (
      await ok(`mutation($d: PriceListCreateInput!) { createPriceList(data: $d) { id code defaultAdjustmentPct } }`, {
        d: { code: `e2e_${s}`, name: 'Lista E2E', defaultAdjustmentPct: '-10' },
      })
    ).createPriceList;
    created.lists.push(list.id);
    expect(list).toMatchObject({ code: `E2E_${s}`.toUpperCase(), defaultAdjustmentPct: '-10' });
    expect(
      await errorOf(`mutation($d: PriceListCreateInput!) { createPriceList(data: $d) { id } }`, { d: { code: `E2E_${s}`, name: 'Otra' } }),
    ).toMatchObject({ code: 'CONFLICT', details: { field: 'code' } });
    expect(
      await errorOf(`mutation($id: BigInt!, $d: PriceListUpdateInput!) { updatePriceList(id: $id, data: $d) { id } }`, {
        id: list.id,
        d: { validFrom: '2026-12-31T00:00:00Z', validTo: '2026-01-01T00:00:00Z' },
      }),
    ).toMatchObject({ details: { field: 'validTo', reason: 'INVALID' } });

    const product = (await ok(`{ products(take: 1, filter: { isActive: true }) { id categoryId } }`)).products[0];
    const RULE = `mutation($d: PriceListRuleCreateInput!) { createPriceListRule(data: $d) { id minQty fixedPriceUsd adjustmentPct } }`;
    const rule = (await ok(RULE, { d: { priceListId: list.id, productId: product.id, fixedPriceUsd: '19.99' } })).createPriceListRule;
    expect(rule).toMatchObject({ minQty: '1', fixedPriceUsd: '19.99', adjustmentPct: null });
    expect(await errorOf(RULE, { d: { priceListId: list.id, productId: product.id, adjustmentPct: '-5' } })).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'minQty' },
    });
    await ok(RULE, { d: { priceListId: list.id, productCategoryId: product.categoryId, minQty: '10', adjustmentPct: '-15' } });
    expect(await errorOf(RULE, { d: { priceListId: list.id, productId: product.id, productCategoryId: product.categoryId, fixedPriceUsd: '1' } })).toMatchObject({
      details: { field: 'productCategoryId', reason: 'INVALID' },
    });

    // Switching the price kind clears the other one
    const switched = await ok(
      `mutation($id: BigInt!, $d: PriceListRuleUpdateInput!) { updatePriceListRule(id: $id, data: $d) { fixedPriceUsd adjustmentPct } }`,
      { id: rule.id, d: { adjustmentPct: '-20' } },
    );
    expect(switched.updatePriceListRule).toEqual({ fixedPriceUsd: null, adjustmentPct: '-20' });
    expect((await ok(`query($id: BigInt!) { priceListRules(priceListId: $id) { id } }`, { id: list.id })).priceListRules).toHaveLength(2);

    // Deleting the list deletes its rules
    await ok(`mutation($id: BigInt!) { deletePriceList(id: $id) { id } }`, { id: list.id });
    expect(await prisma.priceListRule.count({ where: { priceListId: BigInt(list.id) } })).toBe(0);
  });

  it('no longer exposes the generic CRUD inputs for these tables', async () => {
    const body = await gql(`{ __type(name: "PriceListWhereInput") { name } }`);
    expect(body.data!.__type).toBeNull();
  });
});
