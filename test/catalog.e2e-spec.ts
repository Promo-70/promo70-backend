import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Runs against the database in DATABASE_URL (Dev) and deletes everything it creates.
describe('Catalog and price lists (e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const tokens: Record<'cliente' | 'vendedor' | 'catalogo' | 'gerente', string> = {
    cliente: '',
    vendedor: '',
    catalogo: '',
    gerente: '',
  };
  let token = '';
  const s = Date.now().toString(36);
  const testUsernames = [
    `cat-${s}-cliente`,
    `cat-${s}-vendedor`,
    `cat-${s}-catalogo`,
    `cat-${s}-gerente`,
  ];
  const fixtures = { unitMeasureId: '', technicalSourceId: '', carId: '' };
  const created = {
    brands: [] as string[],
    categories: [] as string[],
    products: [] as string[],
    lists: [] as string[],
  };

  const gql = async (query: string, variables: Record<string, unknown> = {}, bearer: string | false = token) => {
    const req = request(app.getHttpServer()).post('/graphql').send({ query, variables });
    const res = await (bearer ? req.set('Authorization', `Bearer ${bearer}`) : req);
    return {
      status: res.status,
      body: res.body as { data?: Record<string, any>; errors?: { message: string; extensions: Record<string, any> }[] },
    };
  };
  const ok = async (query: string, variables: Record<string, unknown> = {}, bearer: string | false = token) => {
    const { body } = await gql(query, variables, bearer);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };
  const errorOf = async (query: string, variables: Record<string, unknown> = {}, bearer: string | false = token) => {
    const { body } = await gql(query, variables, bearer);
    expect(body.errors).toBeDefined();
    return body.errors![0].extensions;
  };

  const CREATE_BRAND = `mutation($d: ManufacturerBrandCreateInput!) { createManufacturerBrand(data: $d) { id name isActive } }`;
  const UPDATE_BRAND = `mutation($id: BigInt!, $d: ManufacturerBrandUpdateInput!) { updateManufacturerBrand(id: $id, data: $d) { id name isActive } }`;
  const CREATE_CATEGORY = `mutation($d: ProductCategoryCreateInput!) { createProductCategory(data: $d) { id slug parentId } }`;
  const UPDATE_CATEGORY = `mutation($id: BigInt!, $d: ProductCategoryUpdateInput!) { updateProductCategory(id: $id, data: $d) { id } }`;
  const CREATE_PRODUCT = `mutation($d: ProductCreateInput!) { createProduct(data: $d) { id oemCode internalSku manufacturerBrandId priceUsd fitmentType } }`;
  const UPDATE_PRODUCT = `mutation($id: BigInt!, $d: ProductUpdateInput!) { updateProduct(id: $id, data: $d) { id name priceUsd } }`;

  async function ensureRole(code: string, name: string, permissionCodes: string[]) {
    const role = await prisma.role.upsert({
      where: { code },
      update: { isActive: true },
      create: { code, name, isActive: true },
    });
    for (const permCode of permissionCodes) {
      const perm = await prisma.permission.upsert({
        where: { code: permCode },
        update: {},
        create: { code: permCode, module: permCode.split('.')[0] },
      });
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: {},
        create: { roleId: role.id, permissionId: perm.id },
      });
    }
    return role.id;
  }

  async function registerUser(username: string, roleId?: bigint) {
    const res = await gql(
      `mutation($i: RegisterInput!) { register(input: $i) { accessToken user { id } } }`,
      { i: { username, email: `${username}@example.test`, fullName: username, password: 'clave-de-prueba-1' } },
      false,
    );
    if (roleId != null) {
      const user = await prisma.user.findUniqueOrThrow({ where: { username }, select: { id: true } });
      await prisma.userRole.create({ data: { userId: user.id, roleId } });
    }
    return res.body.data!.register.accessToken as string;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const [unit, source, car, vendedorRoleId, catalogoRoleId, gerenteRoleId] = await Promise.all([
      prisma.unitMeasure.findFirstOrThrow({ select: { id: true } }),
      prisma.technicalSource.findFirstOrThrow({ where: { isActive: true }, select: { id: true } }),
      prisma.car.findFirstOrThrow({ select: { id: true } }),
      ensureRole('VENDEDOR', 'Vendedor', []),
      ensureRole('CATALOGO', 'Catálogo', ['catalog.write']),
      ensureRole('GERENTE', 'Gerente', ['catalog.write', 'price_list.write']),
    ]);
    Object.assign(fixtures, { unitMeasureId: String(unit.id), technicalSourceId: String(source.id), carId: String(car.id) });

    tokens.cliente = await registerUser(testUsernames[0]);
    tokens.vendedor = await registerUser(testUsernames[1], vendedorRoleId);
    tokens.catalogo = await registerUser(testUsernames[2], catalogoRoleId);
    tokens.gerente = await registerUser(testUsernames[3], gerenteRoleId);
    token = tokens.gerente;
  });

  afterAll(async () => {
    const ids = (list: string[]) => list.map(BigInt);
    await prisma.priceList.deleteMany({ where: { id: { in: ids(created.lists) } } });
    const products = ids(created.products);
    await prisma.productCompatibility.deleteMany({ where: { productId: { in: products } } });
    await prisma.productEquivalence.deleteMany({ where: { OR: [{ productId: { in: products } }, { equivalentProductId: { in: products } }] } });
    await prisma.productAlternateCode.deleteMany({ where: { productId: { in: products } } });
    await prisma.product.deleteMany({ where: { id: { in: products } } });
    await prisma.manufacturerBrand.deleteMany({ where: { id: { in: ids(created.brands) } } });
    for (const id of [...created.categories].reverse()) await prisma.productCategory.deleteMany({ where: { id: BigInt(id) } });
    const users = await prisma.user.findMany({ where: { username: { in: testUsernames } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    if (userIds.length) {
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSecurity.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await app.close();
  });

  it('enforces role permissions on catalog and price list mutations while keeping reads open', async () => {
    // Public reads work without a token
    expect((await ok(`{ manufacturerBrands(take: 1) { id name } }`, {}, false)).manufacturerBrands).toBeDefined();
    expect((await ok(`{ products(take: 1) { id } }`, {}, false)).products).toBeDefined();
    expect((await ok(`{ priceLists(take: 1) { id } }`, {}, false)).priceLists).toBeDefined();

    // Unauthenticated mutations are rejected
    expect((await errorOf(CREATE_BRAND, { d: { name: `Guest-${s}` } }, false)).code).toBe('UNAUTHENTICATED');

    // Customer (no roles) and VENDEDOR are forbidden on both catalog and price lists
    for (const actor of [tokens.cliente, tokens.vendedor]) {
      expect((await errorOf(CREATE_BRAND, { d: { name: `Denied-${s}` } }, actor)).code).toBe('FORBIDDEN');
      expect((await errorOf(CREATE_CATEGORY, { d: { name: `Denied-${s}` } }, actor)).code).toBe('FORBIDDEN');
      expect(
        (await errorOf(`mutation($d: PriceListCreateInput!) { createPriceList(data: $d) { id } }`, { d: { code: `DEN_${s}`, name: 'Denied' } }, actor)).code,
      ).toBe('FORBIDDEN');
    }

    // CATALOGO can write catalog (brand) but is forbidden on price lists
    const brand = (await ok(CREATE_BRAND, { d: { name: `CatalogoBrand-${s}` } }, tokens.catalogo)).createManufacturerBrand;
    created.brands.push(brand.id);
    expect(
      (
        await errorOf(
          `mutation($d: PriceListCreateInput!) { createPriceList(data: $d) { id } }`,
          { d: { code: `CAT_DEN_${s}`, name: 'Denied' } },
          tokens.catalogo,
        )
      ).code,
    ).toBe('FORBIDDEN');

    // me returns roles and permissions
    const me = (await ok(`{ me { username roles permissions } }`, {}, tokens.gerente)).me;
    expect(me.roles).toContain('GERENTE');
    expect(me.permissions).toEqual(expect.arrayContaining(['catalog.write', 'price_list.write']));
  });

  it('manages manufacturer brands, categories, products and their links', async () => {
    // Manufacturer brands: unique case-insensitive name, cannot delete while in use
    const brand = (await ok(CREATE_BRAND, { d: { name: `  E2E Brand ${s}  ` } })).createManufacturerBrand;
    created.brands.push(brand.id);
    expect(brand).toMatchObject({ name: `E2E Brand ${s}`, isActive: true });
    expect(await errorOf(CREATE_BRAND, { d: { name: `e2e brand ${s}` } })).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'name' },
    });
    expect((await ok(UPDATE_BRAND, { id: brand.id, d: { name: `E2E Brand ${s} Updated` } })).updateManufacturerBrand).toMatchObject({
      name: `E2E Brand ${s} Updated`,
    });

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
    const base = { categoryId: child.id, unitMeasureId: fixtures.unitMeasureId, manufacturerBrandId: brand.id, priceUsd: '25.50' };
    const product = (
      await ok(CREATE_PRODUCT, { d: { ...base, oemCode: ` e2e-oem-${s} `, internalSku: `e2e-a-${s}`, name: 'Pastilla E2E A' } })
    ).createProduct;
    created.products.push(product.id);
    expect(product).toMatchObject({
      oemCode: `E2E-OEM-${s}`.toUpperCase(),
      internalSku: `E2E-A-${s}`.toUpperCase(),
      manufacturerBrandId: brand.id,
      priceUsd: '25.5',
      fitmentType: 'SPECIFIC',
    });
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
    expect(await errorOf(CREATE_PRODUCT, { d: { ...base, manufacturerBrandId: '999999999', oemCode: 'X', internalSku: `e2e-d-${s}`, name: 'X' } })).toMatchObject({
      code: 'VAL-001',
      details: { field: 'manufacturerBrandId', reason: 'INVALID' },
    });
    expect((await ok(UPDATE_PRODUCT, { id: product.id, d: { name: 'Pastilla E2E A+', priceUsd: '30' } })).updateProduct).toMatchObject({
      name: 'Pastilla E2E A+',
      priceUsd: '30',
    });

    // Alternate codes: cannot repeat the OEM code
    const ALT = `mutation($d: ProductAlternateCodeCreateInput!) { createProductAlternateCode(data: $d) { id alternateCode } }`;
    const altInput = { productId: product.id, alternateCode: `alt ${s}`, brandReference: 'TRW', technicalSourceId: fixtures.technicalSourceId };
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

    // A category or brand in use cannot be deleted
    expect((await errorOf(`mutation($id: BigInt!) { deleteProductCategory(id: $id) { id } }`, { id: child.id })).code).toBe('FOREIGN_KEY');
    expect((await errorOf(`mutation($id: BigInt!) { deleteManufacturerBrand(id: $id) { id } }`, { id: brand.id })).code).toBe('FOREIGN_KEY');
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
    const body = (await gql(`{ __type(name: "PriceListWhereInput") { name } }`)).body;
    expect(body.data!.__type).toBeNull();
    const brandBody = (await gql(`{ __type(name: "ManufacturerBrandWhereInput") { name } }`)).body;
    expect(brandBody.data!.__type).toBeNull();
  });
});
