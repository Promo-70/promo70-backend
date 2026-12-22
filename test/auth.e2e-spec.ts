import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher, TokenService } from '@nestjs/authentication';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import type { Redis } from 'ioredis';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { hashVerificationToken } from './../src/auth/auth.service.js';
import { SessionActivityService } from './../src/auth/session-activity.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { deleteUsersWithPartners } from './helpers/auth-e2e.helper.js';
import { REDIS_CLIENT } from './../src/redis/redis.module.js';

// Runs against the database in DATABASE_URL (and Redis when REDIS_URL is set) and cleans up its test users.
describe('Auth, Email Verification & Refresh Tokens (e2e)', { timeout: 60_000 }, () => {
  let app: INestApplication<App>;
  const mailbox = new InMemoryMailTransport();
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
      verificationSent
      user { id username email emailVerified roles }
    }
  }`;
  const VERIFY_EMAIL = `mutation($token: String!) { verifyEmail(token: $token) }`;
  const RESEND_VERIFICATION = `mutation($email: String!) { resendVerificationEmail(email: $email) }`;
  const LOGIN = `mutation($input: LoginInput!) {
    login(input: $input) {
      accessToken
      expiresIn
      refreshToken
      refreshExpiresIn
      user { id username emailVerified }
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
  const ME = `{ me { id username roles emailVerified } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(MailTransport)
      .useValue(mailbox)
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
      await prisma.userToken.deleteMany({ where: { userId: user.id } });
      const auditCount = await prisma.auditLog.count({
        where: { OR: [{ userId: user.id }, { entityPublicId: user.publicId }] },
      });
      if (auditCount > 0) {
        // AuditLog is immutable (RNF-02): deactivate audited test users instead of deleting.
        await prisma.user.update({ where: { id: user.id }, data: { isActive: false } });
      } else {
        await prisma.userSecurity.deleteMany({ where: { userId: user.id } });
        await deleteUsersWithPartners(prisma, [user.id]);
      }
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

  it('registers pending confirmation, verifies email, signs in, rotates refresh tokens, detects reuse, logs out, and respects absolute TTL', async () => {
    const prisma = app.get(PrismaService);

    // 1. Register creates a pending account and sends confirmation link (no tokens yet)
    const registered = await gql(REGISTER, {
      input: { username, email, fullName: 'Prueba E2E', password },
    }).expect(200);
    expect(registered.body.errors).toBeUndefined();
    const regData = registered.body.data.register;
    createdUserPublicIds.push(regData.user.id);
    expect(regData.verificationSent).toBe(true);
    expect(regData.user).toMatchObject({ username, email, emailVerified: false, roles: [] });

    // Confirm raw token is in the email link, and ONLY its SHA-256 hex hash is stored in DB
    const sentMail = mailbox.assertSent({ to: email });
    const rawVerifyToken = sentMail.link('/confirmar-correo').searchParams.get('token');
    expect(rawVerifyToken).toBeTruthy();

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { username }, select: { id: true } });
    const dbToken = await prisma.userToken.findFirstOrThrow({
      where: { userId: dbUser.id, tokenType: 'EMAIL_VERIFICATION' },
    });
    expect(dbToken.tokenHash).toBe(hashVerificationToken(rawVerifyToken!));
    expect(dbToken.tokenHash).not.toBe(rawVerifyToken);

    // Duplicate registration is refused with CONFLICT on email
    const duplicate = await gql(REGISTER, {
      input: { username, email, fullName: 'Otra', password },
    });
    expect(duplicate.body.errors?.[0]?.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'email' },
    });

    // Login before verification is refused with EMAIL_NOT_VERIFIED
    const unverifiedLogin = await gql(LOGIN, { input: { login: email, password } }, undefined, '/graphql?lang=es');
    expect(unverifiedLogin.body.errors?.[0]?.extensions?.code).toBe('EMAIL_NOT_VERIFIED');
    expect(unverifiedLogin.body.errors?.[0]?.message).toContain('confirmado');

    // Resend for an unknown email still returns true (no account enumeration)
    const resendUnknown = await gql(RESEND_VERIFICATION, { email: 'desconocido@example.test' }).expect(200);
    expect(resendUnknown.body.data.resendVerificationEmail).toBe(true);

    // Verify email activates the account and writes an AuditLog entry
    const verified = await gql(VERIFY_EMAIL, { token: rawVerifyToken! }).expect(200);
    expect(verified.body.errors).toBeUndefined();
    expect(verified.body.data.verifyEmail).toBe(true);

    // Reusing the same confirmation token fails with INVALID_VERIFICATION_TOKEN
    const reusedVerify = await gql(VERIFY_EMAIL, { token: rawVerifyToken! });
    expect(reusedVerify.body.errors?.[0]?.extensions?.code).toBe('INVALID_VERIFICATION_TOKEN');

    // me requires a bearer token
    const anonymous = await gql(ME);
    expect(anonymous.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

    // 2. Login with email in capitals (Session A) now succeeds
    const loginA = await gql(LOGIN, { input: { login: email.toUpperCase(), password } }).expect(200);
    expect(loginA.body.errors).toBeUndefined();
    const sessionA = loginA.body.data.login;
    expect(sessionA.user).toMatchObject({ username, emailVerified: true });
    expect(sessionA.refreshToken).toEqual(expect.any(String));
    expect(sessionA.refreshExpiresIn).toBeGreaterThan(0);

    const me = await gql(ME, {}, sessionA.accessToken).expect(200);
    expect(me.body.data.me).toEqual({
      id: regData.user.id,
      username,
      roles: [],
      emailVerified: true,
    });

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
    const otherMail = mailbox.assertSent({ to: otherEmail });
    const otherVerifyToken = otherMail.link('/confirmar-correo').searchParams.get('token')!;
    await gql(VERIFY_EMAIL, { token: otherVerifyToken }).expect(200);
    const otherLogin = await gql(LOGIN, { input: { login: otherUsername, password } }).expect(200);

    const crossLogout = await gql(
      LOGOUT,
      { refreshToken: sessionC2.refreshToken },
      otherLogin.body.data.login.accessToken,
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

  it('requests a password reset, resets the password, revokes previous refresh tokens, and signs in with the new password (PL-15)', async () => {
    const REQUEST_RESET = `mutation($email: String!) { requestPasswordReset(email: $email) }`;
    const RESET_PASSWORD = `mutation($token: String!, $newPassword: String!) { resetPassword(token: $token, newPassword: $newPassword) }`;

    // Start an active session before resetting the password
    const beforeLogin = await gql(LOGIN, { input: { login: username, password } }).expect(200);
    const oldRefreshToken = beforeLogin.body.data.login.refreshToken as string;

    // Request password reset for unknown email -> returns true without revealing account status
    const unknownReq = await gql(REQUEST_RESET, { email: 'no-existe@example.test' }).expect(200);
    expect(unknownReq.body.data.requestPasswordReset).toBe(true);

    // Request password reset for our user
    const reqRes = await gql(REQUEST_RESET, { email }).expect(200);
    expect(reqRes.body.data.requestPasswordReset).toBe(true);

    // Wait briefly for async fire-and-forget mail dispatch into InMemoryMailTransport
    let resetMail = mailbox.find({ to: email, subject: 'Restablece tu contraseña en Karsys' });
    for (let i = 0; i < 20 && !resetMail; i++) {
      await new Promise((r) => setTimeout(r, 25));
      resetMail = mailbox.find({ to: email, subject: 'Restablece tu contraseña en Karsys' });
    }
    expect(resetMail).toBeDefined();
    const rawResetToken = resetMail!.link('/restablecer-contrasena').searchParams.get('token')!;
    expect(rawResetToken).toBeTruthy();

    // Reset password succeeds
    const newPassword = 'nueva-clave-segura-2';
    const resetRes = await gql(RESET_PASSWORD, { token: rawResetToken, newPassword }).expect(200);
    expect(resetRes.body.errors).toBeUndefined();
    expect(resetRes.body.data.resetPassword).toBe(true);

    // Reusing the reset link fails with UNAUTHENTICATED (RESET_LINK_INVALID)
    const reusedReset = await gql(RESET_PASSWORD, { token: rawResetToken, newPassword: 'otra-clave-999' });
    expect(reusedReset.body.errors?.[0]?.extensions).toMatchObject({
      code: 'UNAUTHENTICATED',
      reason: 'RESET_LINK_INVALID',
    });

    // Previous refresh token is revoked
    const oldRefreshRes = await gql(REFRESH, { token: oldRefreshToken });
    expect(oldRefreshRes.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

    // Old password fails; new password succeeds
    const oldPwdLogin = await gql(LOGIN, { input: { login: username, password } });
    expect(oldPwdLogin.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

    const newPwdLogin = await gql(LOGIN, { input: { login: username, password: newPassword } }).expect(200);
    expect(newPwdLogin.body.errors).toBeUndefined();
    expect(newPwdLogin.body.data.login.user.username).toBe(username);

    // PL-14: Customer without staff roles cannot sign in as BACKOFFICE
    const customerBackoffice = await gql(LOGIN, {
      input: { login: username, password: newPassword, client: 'BACKOFFICE' },
    });
    expect(customerBackoffice.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    // The reset cut-off is the next whole second: tokens issued in the reset's second are rejected.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    // A customer WEB session has no idle expiry.
    const customerWeb = await gql(LOGIN, {
      input: { login: username, password: newPassword, client: 'WEB' },
    }).expect(200);
    expect(customerWeb.body.data.login.expiresIn).toBe(3600);
    const customerWebToken = customerWeb.body.data.login.accessToken as string;

    // Assign VENDEDOR role: from now on every session of this user follows backoffice rules
    const prisma = app.get(PrismaService);
    const dbUser = await prisma.user.findUniqueOrThrow({ where: { username }, select: { id: true } });
    const vendedorRole = await prisma.role.findUniqueOrThrow({ where: { code: 'VENDEDOR' }, select: { id: true } });
    await prisma.userRole.create({ data: { userId: dbUser.id, roleId: vendedorRole.id } });

    const activity = app.get(SessionActivityService);
    const baseMs = Date.now();
    activity.now = () => baseMs;

    try {
      const webLogin = await gql(LOGIN, {
        input: { login: username, password: newPassword, client: 'WEB' },
      }).expect(200);
      const boLogin = await gql(LOGIN, {
        input: { login: username, password: newPassword, client: 'BACKOFFICE' },
      }).expect(200);
      expect(boLogin.body.errors).toBeUndefined();
      expect(boLogin.body.data.login.expiresIn).toBe(600); // 10m backoffice access token
      // Staff signing in as WEB still get a backoffice session, so they cannot skip the idle expiry
      expect(webLogin.body.data.login.expiresIn).toBe(600);

      const webToken = webLogin.body.data.login.accessToken as string;
      const boToken = boLogin.body.data.login.accessToken as string;
      const boRefresh = boLogin.body.data.login.refreshToken as string;

      // Both sessions work immediately
      expect((await gql(ME, {}, webToken).expect(200)).body.errors).toBeUndefined();
      expect((await gql(ME, {}, boToken).expect(200)).body.errors).toBeUndefined();

      // Advance simulated activity clock past 30 minutes of inactivity
      activity.now = () => baseMs + 31 * 60_000;

      // BACKOFFICE session fails with SESSION_IDLE on both API call and refresh; the customer WEB session keeps working
      const boIdleMe = await gql(ME, {}, boToken, '/graphql?lang=es');
      expect(boIdleMe.body.errors?.[0]?.extensions).toMatchObject({
        code: 'UNAUTHENTICATED',
        reason: 'SESSION_IDLE',
      });
      const boIdleRefresh = await gql(REFRESH, { token: boRefresh });
      expect(boIdleRefresh.body.errors?.[0]?.extensions).toMatchObject({
        code: 'UNAUTHENTICATED',
        reason: 'SESSION_IDLE',
      });
      expect((await gql(ME, {}, webToken)).body.errors?.[0]?.extensions).toMatchObject({
        code: 'UNAUTHENTICATED',
        reason: 'SESSION_IDLE',
      });
      expect((await gql(ME, {}, customerWebToken).expect(200)).body.errors).toBeUndefined();

      // Fresh BACKOFFICE session + logout invalidates both refresh token and activity key
      activity.now = () => baseMs + 32 * 60_000;
      const boLogin2 = await gql(LOGIN, {
        input: { login: username, password: newPassword, client: 'BACKOFFICE' },
      }).expect(200);
      const boToken2 = boLogin2.body.data.login.accessToken as string;
      const boRefresh2 = boLogin2.body.data.login.refreshToken as string;

      const boLogout = await gql(LOGOUT, { refreshToken: boRefresh2 }, boToken2).expect(200);
      expect(boLogout.body.data.logout).toBe(true);

      const boAfterLogoutMe = await gql(ME, {}, boToken2);
      expect(boAfterLogoutMe.body.errors?.[0]?.extensions).toMatchObject({
        code: 'UNAUTHENTICATED',
        reason: 'SESSION_IDLE',
      });
    } finally {
      activity.now = () => Date.now();
      await prisma.userRole.deleteMany({ where: { userId: dbUser.id } });
    }
  });

  it('keeps the public search and health open', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
    const search = await gql(`{ vehicleBrands { id name } }`);
    expect(search.body.errors).toBeUndefined();
  });
});
