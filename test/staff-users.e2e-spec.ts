import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import {
  deleteUsersWithPartners,
  registerVerifiedUser,
} from './helpers/auth-e2e.helper.js';

// PL-16 (staff accounts, activation, audited permission changes) and PL-02 (sign-out ends the
// access token, public catalog hides costs and locations), on Dev.
describe('Staff users and access control (e2e, PL-16, PL-02)', { timeout: 180_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `pl16${Date.now().toString(36)}`;
  const tokens = { admin: '', vendedor: '' };
  const userIds: bigint[] = [];

  type Body = {
    data?: Record<string, any>;
    errors?: { message: string; extensions: Record<string, any> }[];
  };
  const gql = async (query: string, variables: Record<string, unknown>, token?: string) => {
    const req = request(app.getHttpServer()).post('/graphql');
    if (token) req.set('Authorization', `Bearer ${token}`);
    return (await req.send({ query, variables })).body as Body;
  };
  const codeOf = (body: Body) => body.errors?.[0]?.extensions.code;

  async function signUp(name: string, roleCode: string | null) {
    const username = `${s}-${name}`;
    const signed = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: `Usuario ${name}`,
      password: 'clave-de-prueba-1',
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { username },
      select: { id: true, publicId: true },
    });
    userIds.push(user.id);
    if (roleCode) {
      const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
      await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
      await app.get(RbacService).invalidateUser(user.publicId);
    }
    return { ...signed, user };
  }

  const CREATE = `mutation($i: CreateStaffUserInput!) {
    createStaffUser(input: $i) { invitationSent user { id publicId username email isActive } } }`;
  const SET_ACTIVE = `mutation($i: SetUserActiveInput!) { setUserActive(input: $i) { publicId isActive } }`;
  const ME = `query { me { username } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    tokens.admin = (await signUp('admin', 'ADMIN')).accessToken;
    tokens.vendedor = (await signUp('vendedor', 'VENDEDOR')).accessToken;
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userToken.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSecurity.deleteMany({ where: { userId: { in: userIds } } });
      await deleteUsersWithPartners(prisma, userIds);
    }
    await app?.close();
  });

  it('creates a staff account with roles, an invitation and an audit entry; deactivation ends its sessions', async () => {
    const username = `${s}-cajero`;
    const created = await gql(
      CREATE,
      {
        i: {
          username: username.toUpperCase(),
          email: `${username.toUpperCase()}@Example.TEST`,
          fullName: 'Cajera Nueva',
          roleCodes: ['cajero'],
        },
      },
      tokens.admin,
    );
    expect(created.errors).toBeUndefined();
    const staff = created.data!.createStaffUser.user;
    expect(staff).toMatchObject({ username, email: `${username}@example.test`, isActive: true });
    expect(typeof created.data!.createStaffUser.invitationSent).toBe('boolean');
    const id = BigInt(staff.id);
    userIds.push(id);

    const roles = await prisma.userRole.findMany({ where: { userId: id }, select: { role: { select: { code: true } } } });
    expect(roles.map((r) => r.role.code)).toEqual(['CAJERO']);
    const invite = await prisma.userToken.findFirst({ where: { userId: id, tokenType: 'PASSWORD_RESET', usedAt: null } });
    expect(invite!.expiresAt.getTime() - Date.now()).toBeGreaterThan(71 * 3600_000);
    expect(
      await prisma.auditLog.count({ where: { entityName: 'User', entityPublicId: staff.publicId, action: 'CREATE' } }),
    ).toBe(1);
    const partner = await prisma.user.findUniqueOrThrow({ where: { id }, select: { partnerId: true } });
    expect(partner.partnerId).not.toBeNull();

    // Same email in other case: conflict.
    const again = await gql(
      CREATE,
      { i: { username: `${s}-otro`, email: `${username}@EXAMPLE.test`, fullName: 'X', roleCodes: ['CAJERO'] } },
      tokens.admin,
    );
    expect(codeOf(again)).toBe('CONFLICT');

    // The employee chooses a password (here set directly) and signs in.
    const hash = await app.get(PasswordHasher).hash('clave-cajera-1');
    await prisma.userSecurity.update({ where: { userId: id }, data: { passwordHash: hash } });
    const login = await gql(
      `mutation($i: LoginInput!) { login(input: $i) { accessToken } }`,
      { i: { login: username, password: 'clave-cajera-1' } },
    );
    expect(login.errors).toBeUndefined();
    const staffToken = login.data!.login.accessToken as string;
    expect((await gql(ME, {}, staffToken)).data!.me.username).toBe(username);

    const noReason = await gql(SET_ACTIVE, { i: { publicId: staff.publicId, active: false } }, tokens.admin);
    expect(noReason.errors?.[0]?.extensions.details?.field).toBe('reason');
    const off = await gql(
      SET_ACTIVE,
      { i: { publicId: staff.publicId, active: false, reason: 'Fin de contrato' } },
      tokens.admin,
    );
    expect(off.errors).toBeUndefined();
    expect(off.data!.setUserActive.isActive).toBe(false);
    expect(
      await prisma.auditLog.count({
        where: { entityName: 'User', entityPublicId: staff.publicId, action: 'UPDATE', reason: 'Fin de contrato' },
      }),
    ).toBe(1);
    expect(codeOf(await gql(ME, {}, staffToken))).toBe('UNAUTHENTICATED');
  });

  it('keeps staff administration to its permissions; generic User mutations do not exist', async () => {
    const denied = await gql(
      CREATE,
      { i: { username: `${s}-x`, email: `${s}-x@example.test`, fullName: 'X', roleCodes: ['ADMIN'] } },
      tokens.vendedor,
    );
    expect(codeOf(denied)).toBe('FORBIDDEN');
    const generic = await gql(
      `mutation { createUser(data: { username: "x", email: "x@x.x", fullName: "x" }) { id } }`,
      {},
      tokens.admin,
    );
    expect(codeOf(generic)).toBe('GRAPHQL_VALIDATION_FAILED');
  });

  it('audits role assignments with their reason', async () => {
    const target = await signUp('objetivo', null);
    const assigned = await gql(
      `mutation($u: BigInt!, $r: String!, $why: String) { assignRole(userId: $u, roleCode: $r, reason: $why) { publicId } }`,
      { u: target.user.id.toString(), r: 'VENDEDOR', why: 'Ingreso a ventas' },
      tokens.admin,
    );
    expect(assigned.errors).toBeUndefined();
    const row = await prisma.auditLog.findFirst({
      where: { entityName: 'UserRole', entityPublicId: assigned.data!.assignRole.publicId, action: 'CREATE' },
    });
    expect(row?.reason).toBe('Ingreso a ventas');

    const revoked = await gql(
      `mutation($u: BigInt!, $r: String!) { revokeRole(userId: $u, roleCode: $r) }`,
      { u: target.user.id.toString(), r: 'VENDEDOR' },
      tokens.admin,
    );
    expect(revoked.data!.revokeRole).toBe(true);
    expect(
      await prisma.auditLog.count({
        where: { entityName: 'UserRole', entityPublicId: assigned.data!.assignRole.publicId, action: 'DELETE' },
      }),
    ).toBe(1);
  });

  it('PL-02: signing out ends the web access token at once', async () => {
    const customer = await signUp('cliente', null);
    expect((await gql(ME, {}, customer.accessToken)).errors).toBeUndefined();
    const out = await gql(
      `mutation($t: String!) { logout(refreshToken: $t) }`,
      { t: customer.refreshToken },
      customer.accessToken,
    );
    expect(out.data!.logout).toBe(true);
    expect(codeOf(await gql(ME, {}, customer.accessToken))).toBe('UNAUTHENTICATED');
  });

  it('PL-02: public catalog types carry no cost, stock location or warehouse data', async () => {
    const body = await gql(
      `query { __schema { types { name fields { name } } } }`,
      {},
    );
    const publicTypes = body.data!.__schema.types.filter((t: { name: string }) =>
      /^(Public|ProductSearchResult|VehicleSearchResult|VariantRequired|VehicleOption)/.test(t.name),
    );
    expect(publicTypes.length).toBeGreaterThan(3);
    for (const type of publicTypes as Array<{ name: string; fields: { name: string }[] | null }>) {
      for (const f of type.fields ?? []) {
        expect(`${type.name}.${f.name}`).not.toMatch(/cost|location|warehouse|qtyOnHand|reserved/i);
      }
    }
    const asked = await gql(`query { searchByCode(code: "X") { items { costUsd } } }`, {});
    expect(codeOf(asked)).toBe('GRAPHQL_VALIDATION_FAILED');
  });
});
