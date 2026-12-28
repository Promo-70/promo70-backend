import { createHash } from 'node:crypto';
import {
  type AuthenticationStorage,
  PasswordHasher,
  RefreshTokenError,
} from '@nestjs/authentication';
import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import type { RbacService } from '../rbac/rbac.service.js';
import {
  AuthService,
  LOCK_DURATION_MS,
  MAX_FAILED_ATTEMPTS,
  hashVerificationToken,
  type AuthMailer,
  type TokenManager,
} from './auth.service.js';
import { AuthClient } from './auth.types.js';
import { FakeAuthRepository } from './testing/fake-auth.repository.js';

const DEFAULT_REFRESH_EXPIRES_IN = 30 * 86_400;
const RAW_PAIR = { accessToken: 'access', refreshToken: 'refresh-1', expiresIn: 3600 };
const EXPECTED_PAIR = { ...RAW_PAIR, refreshExpiresIn: DEFAULT_REFRESH_EXPIRES_IN };
const VALID = { username: 'Taller.Perez', email: 'Perez@Example.com ', fullName: ' José Pérez ', password: 'correcta-123' };

async function expectGraphQLError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => {
      throw new Error(`expected a ${code} error`);
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(GraphQLError);
  expect((error as GraphQLError).extensions.code).toBe(code);
  return error as GraphQLError;
}

describe('AuthService', () => {
  let repo: FakeAuthRepository;
  let tokens: {
    issue: ReturnType<typeof vi.fn>;
    refresh: ReturnType<typeof vi.fn>;
    revoke: ReturnType<typeof vi.fn>;
    revokeAll: ReturnType<typeof vi.fn>;
  };
  let rbac: { warmUserPermissions: ReturnType<typeof vi.fn>; invalidateUser: ReturnType<typeof vi.fn> };
  let storage: { refreshTokens: { getRefreshToken: ReturnType<typeof vi.fn> } };
  let mail: { send: ReturnType<typeof vi.fn> };
  let service: AuthService;
  let now: Date;
  let i18n: I18nContext;
  const hasher = new PasswordHasher({ logN: 10 });

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  beforeEach(() => {
    repo = new FakeAuthRepository();
    tokens = {
      issue: vi.fn().mockResolvedValue(RAW_PAIR),
      refresh: vi.fn(),
      revoke: vi.fn().mockResolvedValue(true),
      revokeAll: vi.fn().mockResolvedValue(undefined),
    };
    rbac = {
      warmUserPermissions: vi.fn().mockResolvedValue(undefined),
      invalidateUser: vi.fn().mockResolvedValue(undefined),
    };
    storage = {
      refreshTokens: {
        getRefreshToken: vi.fn(),
      },
    };
    mail = {
      send: vi.fn().mockResolvedValue(true),
    };
    service = new AuthService(
      repo,
      hasher,
      tokens as unknown as TokenManager,
      rbac as unknown as RbacService,
      undefined,
      storage as unknown as AuthenticationStorage,
      mail as unknown as AuthMailer,
    );
    now = new Date('2026-12-06T12:00:00Z');
    service.now = () => now;
  });

  const register = (input = VALID) => service.register(input);

  const lastSentToken = (): string => {
    const call = mail.send.mock.calls.at(-1)?.[0];
    expect(call).toBeDefined();
    const url = new URL(call.context.verificationUrl);
    const tok = url.searchParams.get('token');
    expect(tok).toBeTruthy();
    return tok!;
  };

  describe('register', () => {
    it('creates a pending account with hashed password, stores only the token hash, and sends the confirmation email', async () => {
      const result = await register();

      const [account] = repo.accounts;
      expect(account).toMatchObject({
        username: 'taller.perez',
        email: 'perez@example.com',
        fullName: 'José Pérez',
        roles: [],
        emailVerifiedAt: null,
      });
      expect(account.passwordHash).not.toContain('correcta-123');
      expect(await hasher.verify('correcta-123', account.passwordHash)).toBe(true);
      expect(result).toEqual({
        user: expect.objectContaining({
          publicId: account.publicId,
          username: 'taller.perez',
          emailVerified: false,
        }),
        verificationSent: true,
      });
      // Register no longer signs the user in immediately
      expect(tokens.issue).not.toHaveBeenCalled();

      // Verification token stored hashed (SHA-256 hex), never raw
      expect(mail.send).toHaveBeenCalledTimes(1);
      const rawToken = lastSentToken();
      expect(repo.tokens).toHaveLength(1);
      expect(repo.tokens[0].tokenHash).toBe(hashVerificationToken(rawToken));
      expect(repo.tokens[0].tokenHash).not.toBe(rawToken);
    });

    it('keeps the account created even when the mail transport fails (RT-05)', async () => {
      mail.send.mockResolvedValueOnce(false);
      const result = await register();
      expect(repo.accounts).toHaveLength(1);
      expect(result.verificationSent).toBe(false);
    });

    it.each([
      ['username', { ...VALID, username: ' ' }, 'REQUIRED'],
      ['email', { ...VALID, email: '' }, 'REQUIRED'],
      ['fullName', { ...VALID, fullName: '  ' }, 'REQUIRED'],
      ['password', { ...VALID, password: '' }, 'REQUIRED'],
      ['username', { ...VALID, username: 'ab' }, 'INVALID'],
      ['username', { ...VALID, username: 'con espacio' }, 'INVALID'],
      ['email', { ...VALID, email: 'sin-arroba' }, 'INVALID'],
      ['password', { ...VALID, password: 'corta12' }, 'INVALID'],
      ['password', { ...VALID, password: 'x'.repeat(129) }, 'INVALID'],
    ])('rejects a bad %s with VAL-001 %s', async (field, input, reason) => {
      await expectValidationError(register(input), field, reason);
      expect(repo.accounts).toHaveLength(0);
    });

    it.each([
      ['email', { ...VALID, username: 'otro' }],
      ['username', { ...VALID, email: 'otro@example.com' }],
    ])('answers CONFLICT naming the %s already registered without leaking account data', async (field, input) => {
      await register();
      const error = await expectGraphQLError(register(input), 'CONFLICT');
      expect(error.extensions.details).toEqual({ field });
      expect(JSON.stringify(error)).not.toContain('José Pérez');
      expect(repo.accounts).toHaveLength(1);
    });

    it('translates the conflict message', async () => {
      await register();
      const error = await i18n.run('es', () => expectGraphQLError(register(), 'CONFLICT'));
      expect(error.message).toBe('Ya existe una cuenta con ese correo.');
    });
  });

  describe('verifyEmail & resendVerificationEmail', () => {
    it('activates the account, records an audit entry, and rejects reusing the same token', async () => {
      await register();
      const rawToken = lastSentToken();

      await expect(service.verifyEmail(rawToken, 'trace-1')).resolves.toBe(true);
      expect(repo.accounts[0].emailVerifiedAt).toEqual(now);
      expect(repo.audits).toContainEqual(
        expect.objectContaining({
          userId: repo.accounts[0].id,
          userPublicId: repo.accounts[0].publicId,
          action: 'UPDATE',
          traceId: 'trace-1',
        }),
      );

      // Reusing the same token fails with the exact same error code and message
      const usedErr = await expectGraphQLError(service.verifyEmail(rawToken), 'INVALID_VERIFICATION_TOKEN');
      const unknownErr = await expectGraphQLError(service.verifyEmail('does-not-exist'), 'INVALID_VERIFICATION_TOKEN');
      expect(usedErr.message).toBe(unknownErr.message);
    });

    it('rejects an expired token with the same error as an unknown token', async () => {
      await register();
      const rawToken = lastSentToken();

      now = new Date(now.getTime() + 25 * 3_600_000);
      const expiredErr = await expectGraphQLError(service.verifyEmail(rawToken), 'INVALID_VERIFICATION_TOKEN');
      const unknownErr = await expectGraphQLError(service.verifyEmail('missing'), 'INVALID_VERIFICATION_TOKEN');
      expect(expiredErr.message).toBe(unknownErr.message);
      expect(repo.accounts[0].emailVerifiedAt).toBeNull();
    });

    it('resendVerificationEmail returns true for unknown, verified, and unverified emails, respects cooldown, and invalidates older tokens', async () => {
      // Unknown email -> returns true, sends nothing
      await expect(service.resendVerificationEmail('no-existe@example.com')).resolves.toBe(true);
      expect(mail.send).not.toHaveBeenCalled();

      await register();
      const firstToken = lastSentToken();
      mail.send.mockClear();

      // Within 60s cooldown -> returns true silently without sending
      now = new Date(now.getTime() + 30_000);
      await expect(service.resendVerificationEmail('PEREZ@example.com')).resolves.toBe(true);
      expect(mail.send).not.toHaveBeenCalled();

      // Past cooldown -> sends new link and invalidates the previous token
      now = new Date(now.getTime() + 31_000);
      await expect(service.resendVerificationEmail('PEREZ@example.com', 'trace-resend')).resolves.toBe(true);
      expect(mail.send).toHaveBeenCalledTimes(1);
      const secondToken = lastSentToken();
      expect(secondToken).not.toBe(firstToken);

      // Previous token is now invalid; new token works
      await expectGraphQLError(service.verifyEmail(firstToken), 'INVALID_VERIFICATION_TOKEN');
      await expect(service.verifyEmail(secondToken)).resolves.toBe(true);

      // Already verified -> returns true and sends nothing
      mail.send.mockClear();
      now = new Date(now.getTime() + 120_000);
      await expect(service.resendVerificationEmail('perez@example.com')).resolves.toBe(true);
      expect(mail.send).not.toHaveBeenCalled();
    });

    it('resendVerificationEmail answers without waiting for the mail transport', async () => {
      await register();
      now = new Date(now.getTime() + 61_000);
      let deliver!: (sent: boolean) => void;
      mail.send.mockReturnValueOnce(new Promise<boolean>((resolve) => (deliver = resolve)));

      await expect(service.resendVerificationEmail('perez@example.com')).resolves.toBe(true);
      expect(mail.send).toHaveBeenCalledTimes(2);

      deliver(true);
      await service.onApplicationShutdown();
    });
  });

  describe('login', () => {
    beforeEach(async () => {
      await register();
      const tok = lastSentToken();
      await service.verifyEmail(tok);
      tokens.issue.mockClear();
      tokens.revokeAll.mockClear();
    });

    it.each(['perez@example.com', 'PEREZ@example.com', 'taller.perez'])('signs in with %s once verified', async (login) => {
      const result = await service.login({ login, password: 'correcta-123' });
      expect(result.tokens).toEqual(EXPECTED_PAIR);
      expect(tokens.issue).toHaveBeenCalledWith(repo.accounts[0].publicId, {
        method: 'password',
        claims: { client: 'web' },
      });
    });

    it('rejects BACKOFFICE login for a customer without staff roles with FORBIDDEN (PL-14)', async () => {
      const err = await i18n.run('es', () =>
        expectGraphQLError(
          service.login({ login: 'taller.perez', password: 'correcta-123', client: AuthClient.BACKOFFICE }),
          'FORBIDDEN',
        ),
      );
      expect(err.message).toContain('roles de personal');
      expect(tokens.issue).not.toHaveBeenCalled();

      // With a staff role, BACKOFFICE login succeeds with client: 'backoffice'
      repo.accounts[0].roles = ['VENDEDOR'];
      await service.login({ login: 'taller.perez', password: 'correcta-123', client: AuthClient.BACKOFFICE });
      expect(tokens.issue).toHaveBeenCalledWith(repo.accounts[0].publicId, {
        method: 'password',
        claims: { client: 'backoffice' },
      });
    });

    it.each([undefined, AuthClient.WEB, AuthClient.MOBILE])(
      'gives staff a backoffice session even when they sign in as %s (PL-14)',
      async (client) => {
        repo.accounts[0].roles = ['GERENTE'];
        await service.login({ login: 'taller.perez', password: 'correcta-123', client });
        expect(tokens.issue).toHaveBeenCalledWith(repo.accounts[0].publicId, {
          method: 'password',
          claims: { client: 'backoffice' },
        });
      },
    );

    it('rejects an unverified account with EMAIL_NOT_VERIFIED only when the password is correct', async () => {
      repo.accounts[0].emailVerifiedAt = null;
      await expectGraphQLError(
        service.login({ login: 'taller.perez', password: 'incorrecta' }),
        'UNAUTHENTICATED',
      );
      const err = await i18n.run('es', () =>
        expectGraphQLError(
          service.login({ login: 'taller.perez', password: 'correcta-123' }),
          'EMAIL_NOT_VERIFIED',
        ),
      );
      expect(err.message).toContain('confirmado');
      expect(tokens.issue).not.toHaveBeenCalled();
    });

    it('answers the same error for a wrong password and an unknown account', async () => {
      const wrong = await expectGraphQLError(service.login({ login: 'taller.perez', password: 'incorrecta' }), 'UNAUTHENTICATED');
      const unknown = await expectGraphQLError(service.login({ login: 'nadie', password: 'incorrecta' }), 'UNAUTHENTICATED');
      expect(wrong.message).toBe(unknown.message);
      expect(tokens.issue).not.toHaveBeenCalled();
    });

    it('checks a password hash even when the account does not exist', async () => {
      const verify = vi.spyOn(hasher, 'verify');
      await expectGraphQLError(service.login({ login: 'nadie', password: 'x' }), 'UNAUTHENTICATED');
      expect(verify).toHaveBeenCalledWith('x', undefined);
      verify.mockRestore();
    });

    it('rejects missing fields with VAL-001', async () => {
      await expectValidationError(service.login({ login: ' ', password: 'x' }), 'login', 'REQUIRED');
      await expectValidationError(service.login({ login: 'taller.perez', password: '' }), 'password', 'REQUIRED');
    });

    it(`locks the account for 15 minutes, audits ACCOUNT_LOCKED, and revokes all refresh tokens after ${MAX_FAILED_ATTEMPTS} failed attempts`, async () => {
      for (let i = 0; i < MAX_FAILED_ATTEMPTS - 1; i++) {
        await expectGraphQLError(service.login({ login: 'taller.perez', password: 'incorrecta' }), 'UNAUTHENTICATED');
        expect(repo.accounts[0].lockedUntil).toBeNull();
      }
      await expectGraphQLError(
        service.login({ login: 'taller.perez', password: 'incorrecta' }, 'trace-lock'),
        'UNAUTHENTICATED',
      );

      const expectedLockUntil = new Date(now.getTime() + LOCK_DURATION_MS);
      expect(repo.accounts[0].lockedUntil).toEqual(expectedLockUntil);
      expect(repo.accounts[0].failedAttempts).toBe(0);
      expect(tokens.revokeAll).toHaveBeenCalledTimes(1);
      expect(tokens.revokeAll).toHaveBeenCalledWith(repo.accounts[0].publicId);
      expect(repo.audits).toContainEqual(
        expect.objectContaining({
          userId: repo.accounts[0].id,
          userPublicId: repo.accounts[0].publicId,
          action: 'LOGIN',
          reason: 'ACCOUNT_LOCKED',
          newValues: { lockedUntil: expectedLockUntil.toISOString() },
          traceId: 'trace-lock',
        }),
      );

      // A wrong password while locked must NOT extend lockedUntil or bump failedAttempts
      await expectGraphQLError(service.login({ login: 'taller.perez', password: 'incorrecta' }), 'UNAUTHENTICATED');
      expect(repo.accounts[0].lockedUntil).toEqual(expectedLockUntil);
      expect(repo.accounts[0].failedAttempts).toBe(0);

      // Even the right password is refused while locked.
      await expectGraphQLError(service.login({ login: 'taller.perez', password: 'correcta-123' }), 'ACCOUNT_LOCKED');
      expect(tokens.issue).not.toHaveBeenCalled();

      now = new Date(now.getTime() + LOCK_DURATION_MS + 1);
      await service.login({ login: 'taller.perez', password: 'correcta-123' });
      expect(repo.accounts[0]).toMatchObject({ failedAttempts: 0, lockedUntil: null });
    });

    it('does not reveal the lock to someone who does not know the password', async () => {
      repo.accounts[0].lockedUntil = new Date(now.getTime() + 60_000);
      await expectGraphQLError(service.login({ login: 'taller.perez', password: 'incorrecta' }), 'UNAUTHENTICATED');
    });

    it('a successful sign-in resets the failed attempts', async () => {
      await expectGraphQLError(service.login({ login: 'taller.perez', password: 'incorrecta' }), 'UNAUTHENTICATED');
      expect(repo.accounts[0].failedAttempts).toBe(1);
      await service.login({ login: 'taller.perez', password: 'correcta-123' });
      expect(repo.accounts[0].failedAttempts).toBe(0);
    });

    it('rejects an inactive account like an unknown one', async () => {
      repo.accounts[0].isActive = false;
      await expectGraphQLError(service.login({ login: 'taller.perez', password: 'correcta-123' }), 'UNAUTHENTICATED');
    });

    it('stores a stronger hash when the stored one uses weaker parameters', async () => {
      const strong = new PasswordHasher({ logN: 11 });
      service = new AuthService(repo, strong, tokens as unknown as TokenManager);
      service.now = () => now;
      await service.login({ login: 'taller.perez', password: 'correcta-123' });
      expect(repo.accounts[0].passwordHash).toContain('ln=11');
    });

    it('translates the invalid credentials message', async () => {
      const error = await i18n.run('es', () =>
        expectGraphQLError(service.login({ login: 'nadie', password: 'x' }), 'UNAUTHENTICATED'),
      );
      expect(error.message).toBe('Usuario o contraseña incorrectos.');
    });

    it('returns SERVICE_UNAVAILABLE when the refresh token store fails on login', async () => {
      tokens.issue.mockRejectedValueOnce(new Error('ECONNREFUSED'));
      await expectGraphQLError(
        service.login({ login: 'taller.perez', password: 'correcta-123' }),
        'SERVICE_UNAVAILABLE',
      );
    });
  });

  describe('refreshToken', () => {
    beforeEach(async () => {
      await register();
    });

    it('rotates a valid refresh token for an active user', async () => {
      const account = repo.accounts[0];
      tokens.refresh.mockImplementationOnce(
        async (_token: string, opts: { claims: (c: Record<string, unknown>, uid: string) => Promise<Record<string, unknown>> }) => {
          await opts.claims({}, account.publicId);
          return { accessToken: 'access-2', refreshToken: 'refresh-2', expiresIn: 3600 };
        },
      );

      const result = await service.refreshToken('refresh-1');
      expect(result.tokens).toEqual({
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
        expiresIn: 3600,
        refreshExpiresIn: DEFAULT_REFRESH_EXPIRES_IN,
      });
      expect(result.user.publicId).toBe(account.publicId);
    });

    it('refuses refresh for an inactive user with UNAUTHENTICATED (RF-08)', async () => {
      const account = repo.accounts[0];
      account.isActive = false;
      tokens.refresh.mockImplementationOnce(
        async (_token: string, opts: { claims: (c: Record<string, unknown>, uid: string) => Promise<Record<string, unknown>> }) => {
          await opts.claims({}, account.publicId);
          return RAW_PAIR;
        },
      );

      await expectGraphQLError(service.refreshToken('refresh-1'), 'UNAUTHENTICATED');
    });

    it('maps RefreshTokenError reasons to UNAUTHENTICATED with i18n messages', async () => {
      tokens.refresh.mockRejectedValueOnce(new RefreshTokenError('reused'));
      const reused = await i18n.run('es', () =>
        expectGraphQLError(service.refreshToken('refresh-1'), 'UNAUTHENTICATED'),
      );
      expect(reused.extensions.reason).toBe('REUSED');
      expect(reused.message).toBe(
        'Se detectó la reutilización del token de actualización. La sesión fue revocada; inicia sesión de nuevo.',
      );

      tokens.refresh.mockRejectedValueOnce(new RefreshTokenError('expired'));
      const expired = await i18n.run('es', () =>
        expectGraphQLError(service.refreshToken('refresh-1'), 'UNAUTHENTICATED'),
      );
      expect(expired.extensions.reason).toBe('EXPIRED');
      expect(expired.message).toBe('El token de actualización expiró. Inicia sesión de nuevo.');

      tokens.refresh.mockRejectedValueOnce(new RefreshTokenError('invalid'));
      const invalid = await expectGraphQLError(service.refreshToken('refresh-1'), 'UNAUTHENTICATED');
      expect(invalid.extensions.reason).toBe('INVALID');
    });

    it('returns SERVICE_UNAVAILABLE when Redis fails during refresh', async () => {
      tokens.refresh.mockRejectedValueOnce(new Error('Redis connection closed'));
      await expectGraphQLError(service.refreshToken('refresh-1'), 'SERVICE_UNAVAILABLE');
    });
  });

  describe('logout, logoutAll, and RF-07 revocation hooks', () => {
    it('logout revokes only when the token belongs to the signed-in user', async () => {
      const { user } = await register();
      const rawToken = 'my-refresh-token';
      const expectedHash = createHash('sha256').update(rawToken).digest('base64url');

      storage.refreshTokens.getRefreshToken.mockResolvedValueOnce({
        id: expectedHash,
        familyId: 'fam-1',
        userId: user.publicId,
      });
      await expect(service.logout(rawToken, user)).resolves.toBe(true);
      expect(tokens.revoke).toHaveBeenCalledWith(rawToken);

      tokens.revoke.mockClear();
      storage.refreshTokens.getRefreshToken.mockResolvedValueOnce({
        id: expectedHash,
        familyId: 'fam-other',
        userId: 'someone-else',
      });
      await expect(service.logout(rawToken, user)).resolves.toBe(false);
      expect(tokens.revoke).not.toHaveBeenCalled();
    });

    it('logout and logoutAll return SERVICE_UNAVAILABLE when Redis fails', async () => {
      const { user } = await register();
      storage.refreshTokens.getRefreshToken.mockRejectedValueOnce(new Error('Redis down'));
      await expectGraphQLError(service.logout('tok', user), 'SERVICE_UNAVAILABLE');

      tokens.revokeAll.mockRejectedValueOnce(new Error('Redis down'));
      await expectGraphQLError(service.logoutAll(user), 'SERVICE_UNAVAILABLE');
    });

    it('logoutAll revokes all families of the signed-in user', async () => {
      const { user } = await register();
      await expect(service.logoutAll(user)).resolves.toBe(true);
      expect(tokens.revokeAll).toHaveBeenCalledWith(user.publicId);
    });

    it('revokes all sessions on password change (RF-07)', async () => {
      const { user } = await register();
      await service.onPasswordChanged(user.publicId);
      expect(tokens.revokeAll).toHaveBeenCalledWith(user.publicId);
    });

    it('revokes all sessions and invalidates RBAC cache on user deactivation (RF-07)', async () => {
      const { user } = await register();
      await service.onUserDeactivated(user.publicId);
      expect(tokens.revokeAll).toHaveBeenCalledWith(user.publicId);
      expect(rbac.invalidateUser).toHaveBeenCalledWith(user.publicId);
    });
  });

  describe('requestPasswordReset & resetPassword (PL-15)', () => {
    const lastResetToken = (): string => {
      const call = [...mail.send.mock.calls]
        .reverse()
        .find(([arg]) => arg.template === 'password-reset')?.[0];
      expect(call).toBeDefined();
      const url = new URL(call.context.resetUrl);
      const tok = url.searchParams.get('token');
      expect(tok).toBeTruthy();
      return tok!;
    };

    beforeEach(async () => {
      await register();
      mail.send.mockClear();
      tokens.revokeAll.mockClear();
    });

    it('sends a reset link for an existing email and stores only its SHA-256 hash', async () => {
      await expect(service.requestPasswordReset('PEREZ@example.com')).resolves.toBe(true);
      await service.onApplicationShutdown();

      expect(mail.send).toHaveBeenCalledTimes(1);
      const rawToken = lastResetToken();
      const resetTokens = repo.tokens.filter((t) => t.tokenType === 'PASSWORD_RESET');
      expect(resetTokens).toHaveLength(1);
      expect(resetTokens[0].tokenHash).toBe(hashVerificationToken(rawToken));
      expect(resetTokens[0].tokenHash).not.toBe(rawToken);
    });

    it('returns true and sends nothing for unknown or inactive accounts, and validates email format', async () => {
      await expect(service.requestPasswordReset('no-existe@example.com')).resolves.toBe(true);
      await service.onApplicationShutdown();
      expect(mail.send).not.toHaveBeenCalled();

      repo.accounts[0].isActive = false;
      await expect(service.requestPasswordReset('perez@example.com')).resolves.toBe(true);
      await service.onApplicationShutdown();
      expect(mail.send).not.toHaveBeenCalled();

      await expectValidationError(service.requestPasswordReset('invalido'), 'email', 'INVALID');
    });

    it('rejects a 31-minute-old link and a used link with UNAUTHENTICATED (RESET_LINK_INVALID)', async () => {
      await service.requestPasswordReset('perez@example.com');
      await service.onApplicationShutdown();
      const expiredToken = lastResetToken();

      now = new Date(now.getTime() + 31 * 60_000);
      const expiredErr = await i18n.run('es', () =>
        expectGraphQLError(service.resetPassword(expiredToken, 'nueva-clave-123'), 'UNAUTHENTICATED'),
      );
      expect(expiredErr.extensions.reason).toBe('RESET_LINK_INVALID');

      // Issue a fresh link and consume it
      await service.requestPasswordReset('perez@example.com');
      await service.onApplicationShutdown();
      const freshToken = lastResetToken();
      await expect(service.resetPassword(freshToken, 'nueva-clave-123', 'trace-reset')).resolves.toBe(true);

      const usedErr = await expectGraphQLError(
        service.resetPassword(freshToken, 'otra-clave-456'),
        'UNAUTHENTICATED',
      );
      expect(usedErr.extensions.reason).toBe('RESET_LINK_INVALID');
    });

    it('a new link invalidates the previous one (after cooldown)', async () => {
      await service.requestPasswordReset('perez@example.com');
      await service.onApplicationShutdown();
      const first = lastResetToken();
      mail.send.mockClear();

      // Within 60s cooldown -> ignored silently
      now = new Date(now.getTime() + 30_000);
      await service.requestPasswordReset('perez@example.com');
      await service.onApplicationShutdown();
      expect(mail.send).not.toHaveBeenCalled();

      // Past cooldown -> new link invalidates first
      now = new Date(now.getTime() + 31_000);
      await service.requestPasswordReset('perez@example.com');
      await service.onApplicationShutdown();
      const second = lastResetToken();
      expect(second).not.toBe(first);

      await expectGraphQLError(service.resetPassword(first, 'nueva-clave-123'), 'UNAUTHENTICATED');
      await expect(service.resetPassword(second, 'nueva-clave-123')).resolves.toBe(true);
    });

    it('rejects an invalid password without consuming the reset link', async () => {
      await service.requestPasswordReset('perez@example.com');
      await service.onApplicationShutdown();
      const tok = lastResetToken();

      await expectValidationError(service.resetPassword(tok, ''), 'newPassword', 'REQUIRED');
      await expectValidationError(service.resetPassword(tok, 'short'), 'newPassword', 'INVALID');
      await expectValidationError(service.resetPassword(tok, 'x'.repeat(129)), 'newPassword', 'INVALID');

      // Link is still valid after rejected passwords
      await expect(service.resetPassword(tok, 'clave-valida-123')).resolves.toBe(true);
    });

    it('updates password, unlocks account, audits PASSWORD_RESET, and revokes all sessions', async () => {
      repo.accounts[0].failedAttempts = 5;
      repo.accounts[0].lockedUntil = new Date(now.getTime() + 60_000);

      await service.requestPasswordReset('perez@example.com');
      await service.onApplicationShutdown();
      const tok = lastResetToken();

      await expect(service.resetPassword(tok, 'nueva-clave-999', 'trace-p15')).resolves.toBe(true);
      expect(await hasher.verify('nueva-clave-999', repo.accounts[0].passwordHash!)).toBe(true);
      expect(repo.accounts[0].failedAttempts).toBe(0);
      expect(repo.accounts[0].lockedUntil).toBeNull();
      // Rounded up to the next second, so access tokens issued earlier in the same second are rejected.
      expect(repo.accounts[0].passwordUpdatedAt).toEqual(new Date('2026-12-06T12:00:01Z'));
      expect(tokens.revokeAll).toHaveBeenCalledWith(repo.accounts[0].publicId);
      expect(repo.audits).toContainEqual(
        expect.objectContaining({
          userId: repo.accounts[0].id,
          userPublicId: repo.accounts[0].publicId,
          action: 'UPDATE',
          reason: 'PASSWORD_RESET',
          traceId: 'trace-p15',
        }),
      );
    });

    it('allows only one winner under two simultaneous resetPassword calls with the same token', async () => {
      await service.requestPasswordReset('perez@example.com');
      await service.onApplicationShutdown();
      const tok = lastResetToken();

      const results = await Promise.allSettled([
        service.resetPassword(tok, 'nueva-clave-111'),
        service.resetPassword(tok, 'nueva-clave-222'),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect((rejected[0].reason as GraphQLError).extensions).toMatchObject({
        code: 'UNAUTHENTICATED',
        reason: 'RESET_LINK_INVALID',
      });
    });

    it('rolls back password change and responds SERVICE_UNAVAILABLE when Redis fails (RT-05)', async () => {
      const originalHash = repo.accounts[0].passwordHash;
      await service.requestPasswordReset('perez@example.com');
      await service.onApplicationShutdown();
      const tok = lastResetToken();

      tokens.revokeAll.mockRejectedValueOnce(new Error('Redis down'));
      await expectGraphQLError(service.resetPassword(tok, 'nueva-clave-123'), 'SERVICE_UNAVAILABLE');

      // Password was not changed and reset token remains unconsumed
      expect(repo.accounts[0].passwordHash).toBe(originalHash);
      const resetToken = repo.tokens.find((t) => t.tokenType === 'PASSWORD_RESET');
      expect(resetToken?.usedAt).toBeNull();
    });
  });
});
