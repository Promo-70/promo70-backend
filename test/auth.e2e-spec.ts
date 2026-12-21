import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher, TokenService } from '@nestjs/authentication';
import type { Redis } from 'ioredis';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { REDIS_CLIENT } from './../src/redis/redis.module.js';

// Runs against the database in DATABASE_URL (and Redis when REDIS_URL is set) and cleans up its test users.
describe('Auth & Refresh Tokens (e2e)', { timeout: 60_000 }, () => {
  let app: INestApplication<App>;
  const suffix = Date.now().toString(36);
  const username = `e2e-${suffix}`;
  const email = `e2e-${suffix}@example.test`;
  const otherUsername = `e2e-other-${suffix}`;
  const otherEmail = `e2e-other-${suffix}@example.test`;
  const password = 'clave-de-prueba-1';
  const createdUserPublicIds: string[] = [];

  const gql = (
    query: string,
    variables: Record<string, unknown> = {},
    token?: string,
    path = '/graphql',
  ) => {
    const req = request(app.getHttpServer()).post(path).send({ query, variables });
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  const REGISTER = `mutation($input: RegisterInput!) {
    register(input: $input) {
      accessToken
      expiresIn
      refreshToken
      refreshExpiresIn
      user { id username email emailVerified roles }
    }
  }`;
  const LOGIN = `mutation($input: LoginInput!) {
    login(input: $input) {
      accessToken
      expiresIn
      refreshToken
      refreshExpiresIn
      user { id username }
    }
  }`;
  const REFRESH = `mutation($token: String!) {
    refreshToken(token: $token) {
      accessToken
      expiresIn
      refreshToken
      refreshExpiresIn
      user { id username }
    }
  }`;
  const LOGOUT = `mutation($refreshToken: String!) { logout(refreshToken: $refreshToken) }`;
  const LOGOUT_ALL = `mutation { logoutAll }`;
  const ME = `{ me { id username roles } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    const prisma = app.get(PrismaService);
    const redis = app.get<Redis | null>(REDIS_CLIENT);

    const users = await prisma.user.findMany({
      where: { username: { in: [username, otherUsername] } },
      select: { id: true, publicId: true },
    });
    for (const user of users) {
      await prisma.auditLog.deleteMany({ where: { entityPublicId: user.publicId } });
      await prisma.userSecurity.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
    if (redis) {
      for (const publicId of createdUserPublicIds) {
        const userSetKey = `auth:rt:user:${publicId}`;
        const familyIds = await redis.smembers(userSetKey);
        const toDelete = [
          userSetKey,
          ...familyIds.flatMap((fid) => [`auth:rt:revoked:${fid}`, `auth:rt:family:${fid}`]),
        ];
        if (toDelete.length > 0) await redis.del(...toDelete);
      }
    }
    await app.close();
  });

  it('registers, signs in, rotates refresh tokens, detects reuse, logs out, and respects absolute TTL', async () => {
    // 1. Register returns accessToken + refreshToken + refreshExpiresIn
    const registered = await gql(REGISTER, {
      input: { username, email, fullName: 'Prueba E2E', password },
    }).expect(200);
    expect(registered.body.errors).toBeUndefined();
    const regData = registered.body.data.register;
    createdUserPublicIds.push(regData.user.id);
    expect(regData.user).toMatchObject({ username, email, emailVerified: false, roles: [] });
    expect(regData.refreshToken).toEqual(expect.any(String));
    expect(regData.refreshExpiresIn).toBeGreaterThan(0);

    // me requires a bearer token
    const anonymous = await gql(ME);
    expect(anonymous.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    const me = await gql(ME, {}, regData.accessToken).expect(200);
    expect(me.body.data.me).toEqual({ id: regData.user.id, username, roles: [] });

    // Duplicate registration is refused
    const duplicate = await gql(REGISTER, {
      input: { username, email, fullName: 'Otra', password },
    });
    expect(duplicate.body.errors?.[0]?.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'email' },
    });

    // 2. Login with email in capitals (Session A)
    const loginA = await gql(LOGIN, { input: { login: email.toUpperCase(), password } }).expect(200);
    const sessionA = loginA.body.data.login;
    expect(sessionA.user.username).toBe(username);
    expect(sessionA.refreshToken).toEqual(expect.any(String));

    // 3. Rotate Session A's refresh token
    const rotatedA = await gql(REFRESH, { token: sessionA.refreshToken }).expect(200);
    expect(rotatedA.body.errors).toBeUndefined();
    const nextA = rotatedA.body.data.refreshToken;
    expect(nextA.refreshToken).not.toBe(sessionA.refreshToken);
    expect(nextA.accessToken).toEqual(expect.any(String));

    // 4. Reuse detection: presenting the already-spent token fails with UNAUTHENTICATED (REUSED)
    // and revokes the entire family (including nextA.refreshToken), plus writes AuditLog.
    const reused = await gql(REFRESH, { token: sessionA.refreshToken }, undefined, '/graphql?lang=es');
    expect(reused.body.errors?.[0]?.extensions).toMatchObject({
      code: 'UNAUTHENTICATED',
      reason: 'REUSED',
    });
    expect(reused.body.errors?.[0]?.message).toContain('reutilización');

    const successorAfterReuse = await gql(REFRESH, { token: nextA.refreshToken });
    expect(successorAfterReuse.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

    // Wait briefly for the async AuditLog listener to persist
    const prisma = app.get(PrismaService);
    let auditRow = null;
    for (let i = 0; i < 10; i++) {
      auditRow = await prisma.auditLog.findFirst({
        where: { entityPublicId: regData.user.id, action: 'REFRESH_TOKEN_REUSED' },
      });
      if (auditRow) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(auditRow).not.toBeNull();
    expect(auditRow?.newValues).toMatchObject({ familyId: expect.any(String) });
    expect(JSON.stringify(auditRow?.newValues)).not.toContain(sessionA.refreshToken);

    // 5. Logout closes ONLY that session; another session of the same user keeps refreshing
    const loginB = await gql(LOGIN, { input: { login: username, password } }).expect(200);
    const loginC = await gql(LOGIN, { input: { login: username, password } }).expect(200);
    const sessionB = loginB.body.data.login;
    const sessionC = loginC.body.data.login;

    const logoutB = await gql(LOGOUT, { refreshToken: sessionB.refreshToken }, sessionB.accessToken).expect(200);
    expect(logoutB.body.data.logout).toBe(true);

    const refreshBAfterLogout = await gql(REFRESH, { token: sessionB.refreshToken });
    expect(refreshBAfterLogout.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

    const refreshCStillWorks = await gql(REFRESH, { token: sessionC.refreshToken }).expect(200);
    expect(refreshCStillWorks.body.errors).toBeUndefined();
    const sessionC2 = refreshCStillWorks.body.data.refreshToken;

    // 6. Another user cannot logout someone else's refresh token
    const otherReg = await gql(REGISTER, {
      input: { username: otherUsername, email: otherEmail, fullName: 'Otro', password },
    }).expect(200);
    createdUserPublicIds.push(otherReg.body.data.register.user.id);
    const crossLogout = await gql(
      LOGOUT,
      { refreshToken: sessionC2.refreshToken },
      otherReg.body.data.register.accessToken,
    ).expect(200);
    expect(crossLogout.body.data.logout).toBe(false);

    // 7. logoutAll invalidates all remaining sessions of the user
    const logoutAllRes = await gql(LOGOUT_ALL, {}, sessionC2.accessToken).expect(200);
    expect(logoutAllRes.body.data.logoutAll).toBe(true);

    const refreshCAfterLogoutAll = await gql(REFRESH, { token: sessionC2.refreshToken });
    expect(refreshCAfterLogoutAll.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

    // 8. Absolute TTL expiry using TokenService's simulated clock (`now`)
    const tokenService = app.get(TokenService) as unknown as { clock?: () => number };
    const startMs = Date.now();
    tokenService.clock = () => startMs;
    try {
      const loginD = await gql(LOGIN, { input: { login: username, password } }).expect(200);
      const sessionD = loginD.body.data.login;

      // Advance clock past 90 days (AUTH_REFRESH_TOKEN_ABSOLUTE_TTL)
      tokenService.clock = () => startMs + 91 * 24 * 60 * 60 * 1000;
      const expiredRes = await gql(REFRESH, { token: sessionD.refreshToken });
      expect(expiredRes.body.errors?.[0]?.extensions).toMatchObject({
        code: 'UNAUTHENTICATED',
        reason: 'EXPIRED',
      });
    } finally {
      tokenService.clock = undefined;
    }

    // 9. Inactive user cannot refresh even with a valid refresh token (RF-08)
    const loginE = await gql(LOGIN, { input: { login: username, password } }).expect(200);
    const sessionE = loginE.body.data.login;
    await prisma.user.update({ where: { username }, data: { isActive: false } });
    const inactiveRefresh = await gql(REFRESH, { token: sessionE.refreshToken });
    expect(inactiveRefresh.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    await prisma.user.update({ where: { username }, data: { isActive: true } });

    // 10. Redis key hygiene: every auth:rt:* key has a positive TTL and no raw token is stored
    const redis = app.get<Redis | null>(REDIS_CLIENT);
    if (redis) {
      const keys = await redis.keys('auth:rt:*');
      for (const key of keys) {
        expect(key).not.toContain(sessionE.refreshToken);
        const ttl = await redis.pttl(key);
        expect(ttl).toBeGreaterThan(0);
      }
    }
  });

  it('answers SERVICE_UNAVAILABLE on login/refresh when Redis fails, while valid access tokens still work', async () => {
    const redis = app.get<Redis | null>(REDIS_CLIENT);
    if (!redis) return;

    const loginRes = await gql(LOGIN, { input: { login: username, password } }).expect(200);
    const { accessToken, refreshToken } = loginRes.body.data.login;

    const multiSpy = vi.spyOn(redis, 'multi').mockImplementation(() => {
      throw new Error('Redis simulated outage');
    });
    const hgetallSpy = vi.spyOn(redis, 'hgetall').mockRejectedValue(new Error('Redis simulated outage'));

    try {
      const loginWhileDown = await gql(LOGIN, { input: { login: username, password } });
      expect(loginWhileDown.body.errors?.[0]?.extensions?.code).toBe('SERVICE_UNAVAILABLE');

      const refreshWhileDown = await gql(REFRESH, { token: refreshToken });
      expect(refreshWhileDown.body.errors?.[0]?.extensions?.code).toBe('SERVICE_UNAVAILABLE');

      // Access token remains valid because JWT verification does not depend on Redis
      const meWhileDown = await gql(ME, {}, accessToken).expect(200);
      expect(meWhileDown.body.data.me.username).toBe(username);
    } finally {
      multiSpy.mockRestore();
      hgetallSpy.mockRestore();
    }
  });

  it('answers wrong credentials in Spanish with ?lang=es', async () => {
    const res = await request(app.getHttpServer())
      .post('/graphql?lang=es')
      .send({ query: LOGIN, variables: { input: { login: 'nadie-existe', password: 'x' } } });
    expect(res.body.errors[0]).toMatchObject({
      message: 'Usuario o contraseña incorrectos.',
      extensions: { code: 'UNAUTHENTICATED' },
    });
  });

  it('keeps the public search and health open', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
    const search = await gql(`{ vehicleBrands { id name } }`);
    expect(search.body.errors).toBeUndefined();
  });
});
