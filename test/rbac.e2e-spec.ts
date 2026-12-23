import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { GraphQLSchemaHost } from '@nestjs/graphql';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { usdToVes } from './../src/pricing/pricing.rules.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { findUncoveredRootCoordinates } from './../src/rbac/rbac.audit.js';
import { isPublicCoordinate } from './../src/rbac/public-routes.js';
import { RbacEngine } from './../src/rbac/rbac.engine.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { asUser } from './../src/rbac/testing/rbac-test.helpers.js';
import { registerVerifiedUser, deleteUsersWithPartners } from './helpers/auth-e2e.helper.js';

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

    const registered = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: 'RBAC E2E',
      password: 'clave-de-prueba-1',
    });
    token = registered.accessToken;
  });

  afterAll(async () => {
    const user = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (user) {
      await prisma.userSecurity.deleteMany({ where: { userId: user.id } });
      await deleteUsersWithPartners(prisma, [user.id]);
    }
    await app.close();
  });

  it('keeps centralized REST and GraphQL public routes accessible without a token', async () => {
    await request(app.getHttpServer()).get('/').expect(200);
    await request(app.getHttpServer()).get('/health').expect(200);
    await request(app.getHttpServer()).get('/ready').expect(200);
    // Probes that use HEAD hit the same public routes
    await request(app.getHttpServer()).head('/health').expect(200);
    await request(app.getHttpServer()).head('/ready').expect(200);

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

  it('protects generated CRUD operations with generated permission rules', async () => {
    mockRbac.set([]);
    const denied = await gql(`{ carBrands(take: 1) { id } }`);
    expect(denied.errors![0].extensions).toMatchObject({
      code: 'FORBIDDEN',
      required: ['vehicles.carBrand.read'],
    });

    mockRbac.set(['vehicles.carBrand.read']);
    expect((await gql(`{ carBrands(take: 1) { id } }`)).errors).toBeUndefined();

    mockRbac.set(['vehicles.*']);
    expect((await gql(`{ carBrands(take: 1) { id } }`)).errors).toBeUndefined();
  });

  it('covers 100% of root GraphQL coordinates (no uncovered Query or Mutation fields)', () => {
    const schemaHost = app.get(GraphQLSchemaHost);
    const engine = app.get(RbacEngine);
    const uncovered = findUncoveredRootCoordinates(
      schemaHost.schema,
      (coord) => isPublicCoordinate(coord) || engine.hasRule(coord),
    );
    expect(uncovered).toEqual([]);
  });
});

describe('RBAC seeded base roles (e2e, real DB)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);
  const usernames = [`real-admin-${s}`, `real-vendedor-${s}`];
  let adminToken = '';
  let vendedorToken = '';

  const gql = async (query: string, bearer: string | false = false) => {
    let req = request(app.getHttpServer()).post('/graphql').send({ query });
    if (bearer) req = req.set('Authorization', `Bearer ${bearer}`);
    const res = await req;
    return res.body as { data?: Record<string, any>; errors?: { message: string; extensions: Record<string, any> }[] };
  };

  async function registerWithRole(uname: string, roleCode: string) {
    const signed = await registerVerifiedUser(app, prisma, {
      username: uname,
      email: `${uname}@example.test`,
      fullName: uname,
      password: 'clave-de-prueba-1',
    });
    const user = await prisma.user.findUniqueOrThrow({ where: { username: uname }, select: { id: true, publicId: true } });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode }, select: { id: true } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await app.get(RbacService).invalidateUser(user.publicId);
    return signed.accessToken;
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    adminToken = await registerWithRole(usernames[0], 'ADMIN');
    vendedorToken = await registerWithRole(usernames[1], 'VENDEDOR');
  }, 120_000);

  afterAll(async () => {
    const users = await prisma.user.findMany({ where: { username: { in: usernames } }, select: { id: true } });
    const ids = users.map((u) => u.id);
    if (ids.length) {
      await prisma.userRole.deleteMany({ where: { userId: { in: ids } } });
      await prisma.userSecurity.deleteMany({ where: { userId: { in: ids } } });
      await deleteUsersWithPartners(prisma, ids);
    }
    await app.close();
  }, 120_000);

  it('grants ADMIN full access and restricts VENDEDOR to seeded permissions', async () => {
    expect((await gql(`{ carBrands(take: 1) { id } }`, adminToken)).errors).toBeUndefined();
    expect((await gql(`{ priceLists(take: 1) { id } }`, adminToken)).errors).toBeUndefined();

    // VENDEDOR can read products and carBrands, but cannot mutate categories or price lists
    expect((await gql(`{ products(take: 1) { id } }`, vendedorToken)).errors).toBeUndefined();
    expect((await gql(`{ carBrands(take: 1) { id } }`, vendedorToken)).errors).toBeUndefined();
    expect(
      (await gql(`mutation { createProductCategory(data: { name: "Denied ${s}" }) { id } }`, vendedorToken)).errors![0].extensions.code,
    ).toBe('FORBIDDEN');
    expect(
      (await gql(`mutation { createPriceList(data: { code: "DEN_${s}", name: "Denied" }) { id } }`, vendedorToken)).errors![0].extensions.code,
    ).toBe('FORBIDDEN');
  });

  it('invalidates cached permissions immediately on invalidateUser and invalidateAll', async () => {
    const rbac = app.get(RbacService);
    const uname = `cache-${s}`;
    const reg = await registerVerifiedUser(app, prisma, {
      username: uname,
      email: `${uname}@example.test`,
      fullName: 'Cache E2E',
      password: 'clave-de-prueba-1',
    });
    const bearer = reg.accessToken;
    const publicId = reg.user.id;
    const user = await prisma.user.findUniqueOrThrow({ where: { publicId }, select: { id: true } });
    const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: 'ADMIN' }, select: { id: true } });

    try {
      // Populate cache with empty permissions
      expect((await gql(`{ carBrands(take: 1) { id } }`, bearer)).errors![0].extensions.code).toBe('FORBIDDEN');

      // Assign ADMIN role and invalidate only this user
      await prisma.userRole.create({ data: { userId: user.id, roleId: adminRole.id } });
      await rbac.invalidateUser(publicId);
      expect((await gql(`{ carBrands(take: 1) { id } }`, bearer)).errors).toBeUndefined();

      // Remove role and bump global cache version
      await prisma.userRole.deleteMany({ where: { userId: user.id } });
      await rbac.invalidateAll();
      expect((await gql(`{ carBrands(take: 1) { id } }`, bearer)).errors![0].extensions.code).toBe('FORBIDDEN');
    } finally {
      await prisma.userRole.deleteMany({ where: { userId: user.id } });
      await prisma.userSecurity.deleteMany({ where: { userId: user.id } });
      await deleteUsersWithPartners(prisma, [user.id]);
    }
  });

  it('masks Product.costUsd and costVes for VENDEDOR and shows them to ADMIN, reusing cache once per request', async () => {
    const rbac = app.get(RbacService);
    const loadSpy = vi.spyOn(rbac, 'loadUserPermissions');

    const vendorRes = await gql(`{ products(take: 3) { id name costUsd costVes } }`, vendedorToken);
    expect(vendorRes.errors).toBeUndefined();
    expect(vendorRes.data!.products.length).toBeGreaterThan(0);
    for (const p of vendorRes.data!.products) {
      expect(p.name).toBeTruthy();
      expect(p.costUsd).toBeNull();
      expect(p.costVes).toBeNull();
    }
    expect(loadSpy).toHaveBeenCalledTimes(1);
    loadSpy.mockRestore();

    const adminRes = await gql(
      `{ currentRate { rateValue } products(take: 1) { id name priceUsd costUsd priceVes costVes } }`,
      adminToken,
    );
    expect(adminRes.errors).toBeUndefined();
    const product = adminRes.data!.products[0];
    expect(product.costUsd).not.toBeNull();
    // Bolivar amounts: USD × the rate in force, 2 decimals; null while no rate exists
    const rate = adminRes.data!.currentRate?.rateValue;
    expect(product.priceVes).toBe(rate ? usdToVes(product.priceUsd, rate) : null);
    expect(product.costVes).toBe(rate ? usdToVes(product.costUsd, rate) : null);
  });

  it('rejects assigning an inactive role, which would grant nothing', async () => {
    const role = await prisma.role.create({ data: { code: `INACTIVO_${s}`.toUpperCase(), name: 'Inactivo E2E', isActive: false } });
    const target = await prisma.user.findUniqueOrThrow({ where: { username: usernames[1] }, select: { id: true } });
    try {
      const res = await gql(`mutation { assignRole(userId: "${target.id}", roleCode: "${role.code}") { id } }`, adminToken);
      expect(res.errors![0].extensions).toMatchObject({ code: 'VAL-001', details: { field: 'roleCode', reason: 'INVALID' } });
      expect(await prisma.userRole.count({ where: { roleId: role.id } })).toBe(0);
    } finally {
      await prisma.role.delete({ where: { id: role.id } });
    }
  });

  it('returns expanded effective permissions from Query.myPermissions', async () => {
    const vendorPerms = await gql(`{ myPermissions }`, vendedorToken);
    expect(vendorPerms.errors).toBeUndefined();
    const list: string[] = vendorPerms.data!.myPermissions;
    expect(list.some((c) => c.includes('*'))).toBe(false);
    expect(list).toContain('catalog.product.read');
    expect(list).not.toContain('catalog.product.create');
    expect(list).not.toContain('rbac.manage');

    const adminPerms = await gql(`{ myPermissions }`, adminToken);
    expect(adminPerms.errors).toBeUndefined();
    const adminList: string[] = adminPerms.data!.myPermissions;
    expect(adminList.some((c) => c.includes('*'))).toBe(false);
    expect(adminList).toContain('rbac.manage');
    expect(adminList).toContain('pricing.cost.read');
    expect(adminList).toContain('catalog.product.delete');
  });

  it('enforces rbac.manage on admin operations and takes effect immediately on role/permission changes', async () => {
    // VENDEDOR cannot query roles or call assignRole
    expect((await gql(`{ roles { code } }`, vendedorToken)).errors![0].extensions).toMatchObject({
      code: 'FORBIDDEN',
      required: ['rbac.manage'],
    });
    expect(
      (await gql(`mutation { assignRole(userId: "1", roleCode: "ADMIN") { id } }`, vendedorToken)).errors![0].extensions.code,
    ).toBe('FORBIDDEN');

    // ADMIN can list roles and permissions
    expect((await gql(`{ roles { code } }`, adminToken)).errors).toBeUndefined();
    expect((await gql(`{ permissions(module: "catalog") { code } }`, adminToken)).errors).toBeUndefined();

    // Create a temporary user and role to test immediate assign/revoke + grant/revoke
    const uname = `adm-${s}`;
    const roleCode = `TMP_${s}`.toUpperCase();
    const reg = await registerVerifiedUser(app, prisma, {
      username: uname,
      email: `${uname}@example.test`,
      fullName: 'Admin Target',
      password: 'clave-de-prueba-1',
    });
    const targetToken = reg.accessToken;
    const targetPublicId = reg.user.id;
    const targetUser = await prisma.user.findUniqueOrThrow({ where: { publicId: targetPublicId }, select: { id: true } });
    const tempRole = await prisma.role.create({ data: { code: roleCode, name: 'Temp Role', isActive: true } });

    try {
      // Initially denied
      expect((await gql(`{ carBrands(take: 1) { id } }`, targetToken)).errors![0].extensions.code).toBe('FORBIDDEN');

      // assignRole(ADMIN) takes effect immediately
      expect((await gql(`mutation { assignRole(userId: "${targetUser.id}", roleCode: "ADMIN") { id } }`, adminToken)).errors).toBeUndefined();
      expect((await gql(`{ carBrands(take: 1) { id } }`, targetToken)).errors).toBeUndefined();

      // revokeRole(ADMIN) takes effect immediately
      expect((await gql(`mutation { revokeRole(userId: "${targetUser.id}", roleCode: "ADMIN") }`, adminToken)).errors).toBeUndefined();
      expect((await gql(`{ carBrands(take: 1) { id } }`, targetToken)).errors![0].extensions.code).toBe('FORBIDDEN');

      // Assign empty temp role, then grantPermission -> immediate access -> revokePermission -> immediate denial
      await gql(`mutation { assignRole(userId: "${targetUser.id}", roleCode: "${roleCode}") { id } }`, adminToken);
      expect((await gql(`{ carBrands(take: 1) { id } }`, targetToken)).errors![0].extensions.code).toBe('FORBIDDEN');

      expect(
        (await gql(`mutation { grantPermission(roleCode: "${roleCode}", permissionCode: "vehicles.carBrand.read") { id } }`, adminToken)).errors,
      ).toBeUndefined();
      expect((await gql(`{ carBrands(take: 1) { id } }`, targetToken)).errors).toBeUndefined();

      expect(
        (await gql(`mutation { revokePermission(roleCode: "${roleCode}", permissionCode: "vehicles.carBrand.read") }`, adminToken)).errors,
      ).toBeUndefined();
      expect((await gql(`{ carBrands(take: 1) { id } }`, targetToken)).errors![0].extensions.code).toBe('FORBIDDEN');
    } finally {
      await prisma.rolePermission.deleteMany({ where: { roleId: tempRole.id } });
      await prisma.userRole.deleteMany({ where: { OR: [{ userId: targetUser.id }, { roleId: tempRole.id }] } });
      await prisma.role.deleteMany({ where: { id: tempRole.id } });
      await prisma.userSecurity.deleteMany({ where: { userId: targetUser.id } });
      await deleteUsersWithPartners(prisma, [targetUser.id]);
    }
  });
});

describe('RBAC Redis outage fallback (e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);
  const username = `fallback-${s}`;
  let token = '';

  const gql = async (query: string, bearer: string | false = token) => {
    let req = request(app.getHttpServer()).post('/graphql').send({ query });
    if (bearer) req = req.set('Authorization', `Bearer ${bearer}`);
    const res = await req;
    return res.body as { data?: Record<string, any>; errors?: { message: string; extensions: Record<string, any> }[] };
  };

  beforeAll(async () => {
    const { PERMISSION_CACHE } = await import('./../src/rbac/cache/permission-cache.interface.js');
    const downCache = {
      stamp: async () => { throw new Error('Redis connection refused'); },
      get: async () => { throw new Error('Redis connection refused'); },
      set: async () => { throw new Error('Redis connection refused'); },
      invalidateUser: async () => { throw new Error('Redis connection refused'); },
      invalidateAll: async () => { throw new Error('Redis connection refused'); },
      ping: async () => { throw new Error('Redis connection refused'); },
    };

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(PERMISSION_CACHE)
      .useValue(downCache)
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    prisma = app.get(PrismaService);

    const reg = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: 'Fallback E2E',
      password: 'clave-de-prueba-1',
    });
    token = reg.accessToken;
    const user = await prisma.user.findUniqueOrThrow({ where: { username }, select: { id: true } });
    const role = await prisma.role.findUniqueOrThrow({ where: { code: 'VENDEDOR' }, select: { id: true } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
  });

  afterAll(async () => {
    const user = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (user) {
      await prisma.userRole.deleteMany({ where: { userId: user.id } });
      await prisma.userSecurity.deleteMany({ where: { userId: user.id } });
      await deleteUsersWithPartners(prisma, [user.id]);
    }
    await app.close();
  });

  it('keeps answering with accurate Postgres permissions and stays ready, reporting redis degraded', async () => {
    expect((await gql(`{ products(take: 1) { id } }`)).errors).toBeUndefined();
    expect(
      (await gql(`mutation { createPriceList(data: { code: "FB_${s}", name: "Denied" }) { id } }`)).errors![0].extensions.code,
    ).toBe('FORBIDDEN');

    const ready = await request(app.getHttpServer()).get('/ready').expect(200);
    expect(ready.body).toMatchObject({ status: 'ok', info: { redis: { status: 'up', degraded: true } } });
  });
});
