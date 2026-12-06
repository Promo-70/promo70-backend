import { PasswordHasher } from '@nestjs/authentication';
import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { AuthService, LOCK_DURATION_MS, MAX_FAILED_ATTEMPTS, type TokenIssuer } from './auth.service.js';
import { FakeAuthRepository } from './testing/fake-auth.repository.js';

const PAIR = { accessToken: 'access', expiresIn: 3600 };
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
  let tokens: { issue: ReturnType<typeof vi.fn> };
  let service: AuthService;
  let now: Date;
  let i18n: I18nContext;
  const hasher = new PasswordHasher({ logN: 10 });

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  beforeEach(() => {
    repo = new FakeAuthRepository();
    tokens = { issue: vi.fn().mockResolvedValue(PAIR) };
    service = new AuthService(repo, hasher, tokens as unknown as TokenIssuer);
    now = new Date('2026-12-06T12:00:00Z');
    service.now = () => now;
  });

  const register = (input = VALID) => service.register(input);

  describe('register', () => {
    it('creates the account with a hashed password, normalized fields and no roles', async () => {
      const result = await register();

      const [account] = repo.accounts;
      expect(account).toMatchObject({ username: 'taller.perez', email: 'perez@example.com', fullName: 'José Pérez', roles: [] });
      expect(account.passwordHash).not.toContain('correcta-123');
      expect(await hasher.verify('correcta-123', account.passwordHash)).toBe(true);
      expect(result.user).toMatchObject({ publicId: account.publicId, username: 'taller.perez', emailVerified: false });
    });

    it('signs the new user in, with the public id as the token subject', async () => {
      const result = await register();
      expect(tokens.issue).toHaveBeenCalledWith(repo.accounts[0].publicId, { method: 'password' });
      expect(result.tokens).toEqual(PAIR);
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
    ])('answers CONFLICT naming the %s already registered', async (field, input) => {
      await register();
      const error = await expectGraphQLError(register(input), 'CONFLICT');
      expect(error.extensions.details).toEqual({ field });
      expect(repo.accounts).toHaveLength(1);
    });

    it('translates the conflict message', async () => {
      await register();
      const error = await i18n.run('es', () => expectGraphQLError(register(), 'CONFLICT'));
      expect(error.message).toBe('Ya existe una cuenta con ese correo.');
    });
  });

  describe('login', () => {
    beforeEach(async () => {
      await register();
      tokens.issue.mockClear();
    });

    it.each(['perez@example.com', 'PEREZ@example.com', 'taller.perez'])('signs in with %s', async (login) => {
      const result = await service.login({ login, password: 'correcta-123' });
      expect(result.tokens).toEqual(PAIR);
      expect(tokens.issue).toHaveBeenCalledWith(repo.accounts[0].publicId, { method: 'password' });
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

    it(`locks the account for 15 minutes after ${MAX_FAILED_ATTEMPTS} failed attempts`, async () => {
      for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
        await expectGraphQLError(service.login({ login: 'taller.perez', password: 'incorrecta' }), 'UNAUTHENTICATED');
      }
      expect(repo.accounts[0].lockedUntil).toEqual(new Date(now.getTime() + LOCK_DURATION_MS));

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
      service = new AuthService(repo, strong, tokens as unknown as TokenIssuer);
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
  });

});
