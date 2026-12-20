import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { ConfigModule } from '@nestjs/config';
import { AppModule } from './../src/app.module.js';
import { ProductService } from './../src/catalog/product.service.js';
import { AUDIT_RECORDER } from './../src/common/audit.js';
import { PrismaModule } from './../src/prisma/prisma.module.js';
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
  }, 120_000);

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
      await prisma.auditLog.deleteMany({ where: { userId: user.id } });
      await prisma.userRole.deleteMany({ where: { userId: user.id } });
      await prisma.userSecurity.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  }, 120_000);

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

// SE-03: catalog writes need the catalog role, are audited, and show up in the public search.
describe('Catalog permissions, audit and public search (e2e, SE-03)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `se03${Date.now().toString(36)}`;
  const tokens = { catalogo: '', vendedor: '' };
  const fx = { unitMeasureId: '', manufacturerId: '', sourceId: '', inactiveSourceId: '', carId: '', categoryId: '', catalogoId: 0n };
  const productIds: string[] = [];

  const gql = async (query: string, variables: Record<string, unknown> = {}, token: string | false = tokens.catalogo) => {
    let req = request(app.getHttpServer()).post('/graphql').send({ query, variables });
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return (await req).body as { data?: Record<string, any>; errors?: { message: string; extensions: Record<string, any> }[] };
  };
  const ok = async (query: string, variables: Record<string, unknown> = {}) => {
    const body = await gql(query, variables);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };
  const errorOf = async (query: string, variables: Record<string, unknown> = {}, token: string | false = tokens.catalogo) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeDefined();
    return body.errors![0].extensions;
  };

  async function signUpAs(name: string, roleCode: string) {
    const username = `${s}-${name}`;
    const res = await gql(
      `mutation($i: RegisterInput!) { register(input: $i) { accessToken } }`,
      { i: { username, email: `${username}@example.test`, fullName: username, password: 'clave-de-prueba-1' } },
      false,
    );
    const user = await prisma.user.findUniqueOrThrow({ where: { username }, select: { id: true, publicId: true } });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode }, select: { id: true } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await app.get(RbacService).invalidateUser(user.publicId);
    return { token: res.data!.register.accessToken as string, id: user.id };
  }

  const CREATE_PRODUCT = `mutation($d: ProductCreateInput!) { createProduct(data: $d) { id publicId oemCode } }`;
  const productInput = (suffix: string) => ({
    categoryId: fx.categoryId,
    unitMeasureId: fx.unitMeasureId,
    manufacturerId: fx.manufacturerId,
    oemCode: `${s}${suffix}`,
    internalSku: `${s}-${suffix}`,
    name: `Pastilla ${suffix}`,
    priceUsd: '12.00',
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const catalogo = await signUpAs('catalogo', 'CATALOGO');
    tokens.catalogo = catalogo.token;
    fx.catalogoId = catalogo.id;
    tokens.vendedor = (await signUpAs('vendedor', 'VENDEDOR')).token;

    const [unit, manufacturer, source, car] = await Promise.all([
      prisma.unitMeasure.findFirstOrThrow({ select: { id: true } }),
      prisma.manufacturer.findFirstOrThrow({ select: { id: true } }),
      prisma.technicalSource.findFirstOrThrow({ where: { isActive: true }, select: { id: true } }),
      prisma.car.findFirstOrThrow({ select: { id: true } }),
    ]);
    const inactive = await prisma.technicalSource.create({
      data: { title: `Fuente sin publicar ${s}`, sourceType: 'SUPPLIER_CATALOG', version: '1', uploadedBy: catalogo.id, isActive: false },
    });
    const category = await prisma.productCategory.create({
      data: { name: `Frenos ${s}`, slug: `frenos-${s}`, determinantVariableName: 'Posición' },
    });
    Object.assign(fx, {
      unitMeasureId: String(unit.id),
      manufacturerId: String(manufacturer.id),
      sourceId: String(source.id),
      inactiveSourceId: String(inactive.id),
      carId: String(car.id),
      categoryId: String(category.id),
    });
  }, 120_000);

  afterAll(async () => {
    if (prisma) {
      const ids = productIds.map(BigInt);
      await prisma.productCompatibility.deleteMany({ where: { productId: { in: ids } } });
      await prisma.productEquivalence.deleteMany({ where: { OR: [{ productId: { in: ids } }, { equivalentProductId: { in: ids } }] } });
      await prisma.productAlternateCode.deleteMany({ where: { productId: { in: ids } } });
      await prisma.product.deleteMany({ where: { id: { in: ids } } });
      if (fx.categoryId) await prisma.productCategory.deleteMany({ where: { id: BigInt(fx.categoryId) } });
      if (fx.inactiveSourceId) await prisma.technicalSource.deleteMany({ where: { id: BigInt(fx.inactiveSourceId) } });
      const users = await prisma.user.findMany({ where: { username: { startsWith: `${s}-` } }, select: { id: true } });
      const userIds = users.map((u) => u.id);
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSecurity.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app?.close();
  }, 120_000);

  it('rejects catalog writes without a token or without the catalog role, and lets sellers read', async () => {
    expect((await errorOf(CREATE_PRODUCT, { d: productInput('X') }, false)).code).toBe('UNAUTHENTICATED');
    expect((await errorOf(CREATE_PRODUCT, { d: productInput('X') }, tokens.vendedor)).code).toBe('FORBIDDEN');
    expect(
      (await errorOf(`mutation($id: BigInt!) { deleteProductCategory(id: $id) { id } }`, { id: fx.categoryId }, tokens.vendedor)).code,
    ).toBe('FORBIDDEN');
    expect((await gql(`{ products(take: 1) { id } }`, {}, tokens.vendedor)).errors).toBeUndefined();
  });

  it('a saved active part appears in the public search right away, and its creation is audited', async () => {
    const product = (await ok(CREATE_PRODUCT, { d: productInput('A') })).createProduct;
    productIds.push(product.id);

    const search = await gql(`query($c: String) { searchByCode(code: $c) { total items { oemCode } } }`, { c: product.oemCode }, false);
    expect(search.errors).toBeUndefined();
    expect(search.data!.searchByCode).toMatchObject({ total: 1, items: [{ oemCode: product.oemCode }] });

    const entry = await prisma.auditLog.findFirstOrThrow({ where: { entityPublicId: product.publicId } });
    expect(entry).toMatchObject({ action: 'CREATE', entityName: 'Product', userId: fx.catalogoId, oldValues: null });
    expect(entry.newValues).toMatchObject({ oemCode: product.oemCode, priceUsd: '12' });
    expect(entry.traceId).toBeTruthy();
  });

  it('rejects links without a source, or with an inactive one, naming the field', async () => {
    const [p1, p2] = [(await ok(CREATE_PRODUCT, { d: productInput('B') })).createProduct, (await ok(CREATE_PRODUCT, { d: productInput('C') })).createProduct];
    productIds.push(p1.id, p2.id);

    const EQ = `mutation($d: ProductEquivalenceCreateInput!) { createProductEquivalence(data: $d) { id } }`;
    expect(await errorOf(EQ, { d: { productId: p1.id, equivalentProductId: p2.id } })).toMatchObject({
      code: 'VAL-001',
      details: { field: 'technicalSourceId', reason: 'REQUIRED' },
    });
    expect(await errorOf(EQ, { d: { productId: p1.id, equivalentProductId: p2.id, technicalSourceId: fx.inactiveSourceId } })).toMatchObject({
      code: 'VAL-001',
      details: { field: 'technicalSourceId', reason: 'INVALID' },
    });

    const ALT = `mutation($d: ProductAlternateCodeCreateInput!) { createProductAlternateCode(data: $d) { id } }`;
    const alt = (await ok(ALT, { d: { productId: p1.id, alternateCode: `${s}ALT`, technicalSourceId: fx.sourceId } })).createProductAlternateCode;
    expect(
      await errorOf(`mutation($id: BigInt!, $d: ProductAlternateCodeUpdateInput!) { updateProductAlternateCode(id: $id, data: $d) { id } }`, {
        id: alt.id,
        d: { technicalSourceId: fx.inactiveSourceId },
      }),
    ).toMatchObject({ code: 'VAL-001', details: { field: 'technicalSourceId', reason: 'INVALID' } });
  });

  it('records user, date, old and new value when a compatibility changes, and the full row when a link is deleted', async () => {
    const product = (await ok(CREATE_PRODUCT, { d: productInput('D') })).createProduct;
    productIds.push(product.id);
    const compat = (
      await ok(`mutation($d: ProductCompatibilityCreateInput!) { createProductCompatibility(data: $d) { id publicId } }`, {
        d: { productId: product.id, carId: fx.carId, technicalSourceId: fx.sourceId, determinantVariableValue: 'Delantera' },
      })
    ).createProductCompatibility;

    const before = new Date(Date.now() - 1000);
    await ok(`mutation($id: BigInt!, $d: ProductCompatibilityUpdateInput!) { updateProductCompatibility(id: $id, data: $d) { id } }`, {
      id: compat.id,
      d: { determinantVariableValue: 'Trasera' },
    });
    const change = await prisma.auditLog.findFirstOrThrow({ where: { entityPublicId: compat.publicId, action: 'UPDATE' } });
    expect(change).toMatchObject({ entityName: 'ProductCompatibility', userId: fx.catalogoId });
    expect(change.oldValues).toMatchObject({ determinantVariableValue: 'Delantera' });
    expect(change.newValues).toMatchObject({ determinantVariableValue: 'Trasera', verifiedBy: String(fx.catalogoId) });
    expect(change.createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime());

    await ok(`mutation($id: BigInt!) { deleteProductCompatibility(id: $id) { id } }`, { id: compat.id });
    const removal = await prisma.auditLog.findFirstOrThrow({ where: { entityPublicId: compat.publicId, action: 'DELETE' } });
    expect(removal.oldValues).toMatchObject({ determinantVariableValue: 'Trasera', productId: product.id });
    expect(removal.newValues).toBeNull();
  });
});

describe('Catalog audit failure (e2e, SE-03)', { timeout: 120_000 }, () => {
  it('rolls back the catalog change when the audit entry cannot be written', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
      providers: [ProductService],
    })
      .overrideProvider(AUDIT_RECORDER)
      .useValue({ record: () => Promise.reject(new Error('audit log unavailable')) })
      .compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    try {
      const prisma = app.get(PrismaService);
      const [category, unit, manufacturer, user] = await Promise.all([
        prisma.productCategory.findFirstOrThrow({ select: { id: true } }),
        prisma.unitMeasure.findFirstOrThrow({ select: { id: true } }),
        prisma.manufacturer.findFirstOrThrow({ select: { id: true } }),
        prisma.user.findFirstOrThrow({ select: { id: true } }),
      ]);
      const sku = `SE03-ROLLBACK-${Date.now().toString(36)}`.toUpperCase();
      await expect(
        app.get(ProductService).create(
          { categoryId: category.id, unitMeasureId: unit.id, manufacturerId: manufacturer.id, oemCode: sku, internalSku: sku, name: 'No debe quedar', priceUsd: '1' },
          { userId: user.id, traceId: 'e2e-rollback' },
        ),
      ).rejects.toThrow('audit log unavailable');
      expect(await prisma.product.count({ where: { internalSku: sku } })).toBe(0);
    } finally {
      await app.close();
    }
  });
});
