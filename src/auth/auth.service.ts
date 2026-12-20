import { Inject, Injectable, Optional } from '@nestjs/common';
import { PasswordHasher, TokenService, type AccessTokenResult } from '@nestjs/authentication';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { validationError } from '../common/validation-error.js';
import '../i18n/translations.js';
import { RbacService } from '../rbac/rbac.service.js';
import { AUTH_REPOSITORY, type AuthAccount, type AuthRepository, type AuthUser } from './auth.repository.js';

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_DURATION_MS = 15 * 60 * 1000;

const USERNAME = /^[a-z0-9._-]{3,50}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

/** The part of TokenService AuthService uses. */
export type TokenIssuer = Pick<TokenService, 'issue'>;

export interface RegisterInput {
  username?: string | null;
  email?: string | null;
  fullName?: string | null;
  password?: string | null;
}

export interface LoginInput {
  /** Email or username */
  login?: string | null;
  password?: string | null;
}

export interface AuthResult {
  tokens: AccessTokenResult;
  user: AuthUser;
}

@Injectable()
export class AuthService {
  /** Clock, replaced in tests. */
  now = () => new Date();

  constructor(
    @Inject(AUTH_REPOSITORY) private readonly repo: AuthRepository,
    private readonly hasher: PasswordHasher,
    @Inject(TokenService) private readonly tokens: TokenIssuer,
    @Optional() private readonly rbac?: RbacService,
  ) {}

  /** Public sign-up: creates a customer account without roles and signs it in. */
  async register(input: RegisterInput): Promise<AuthResult> {
    const username = required('username', input.username).toLowerCase();
    const email = required('email', input.email).toLowerCase();
    const fullName = required('fullName', input.fullName);
    const password = input.password ?? '';
    if (!password) throw validationError('password', 'REQUIRED');
    if (!USERNAME.test(username)) throw validationError('username', 'INVALID');
    if (!EMAIL.test(email) || email.length > 150) throw validationError('email', 'INVALID');
    if (fullName.length > 200) throw validationError('fullName', 'INVALID');
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) throw validationError('password', 'INVALID');

    const taken = await this.repo.findTaken(email, username);
    if (taken.email) throw conflict('email', t('errors.auth.emailTaken'));
    if (taken.username) throw conflict('username', t('errors.auth.usernameTaken'));

    const account = await this.repo.createAccount({ username, email, fullName, passwordHash: await this.hasher.hash(password) });
    return this.signIn(account);
  }

  /**
   * Password sign-in with email or username. Unknown accounts, inactive ones and
   * wrong passwords get the same answer, after the same hash check.
   */
  async login(input: LoginInput): Promise<AuthResult> {
    const login = required('login', input.login).toLowerCase();
    const password = input.password ?? '';
    if (!password) throw validationError('password', 'REQUIRED');

    const account = await this.repo.findAccountByLogin(login);
    const valid = await this.hasher.verify(password, account?.passwordHash ?? undefined);
    if (!account || !valid) {
      if (account) await this.recordFailure(account);
      throw invalidCredentials();
    }
    // Only someone who knows the password learns that the account is locked.
    if (account.lockedUntil && account.lockedUntil > this.now()) {
      throw new GraphQLError(t('errors.auth.accountLocked'), {
        extensions: { code: 'ACCOUNT_LOCKED', lockedUntil: account.lockedUntil.toISOString() },
      });
    }

    const rehash = this.hasher.needsRehash(account.passwordHash!) ? await this.hasher.hash(password) : undefined;
    await this.repo.recordSuccessfulLogin(account.id, this.now(), rehash);
    return this.signIn(account);
  }

  private async signIn(account: AuthAccount): Promise<AuthResult> {
    const tokens = await this.tokens.issue(account.publicId, { method: 'password' });
    await this.rbac?.warmUserPermissions(account.publicId);
    return { tokens, user: toUser(account) };
  }

  private async recordFailure(account: AuthAccount) {
    const attempts = account.failedAttempts + 1;
    if (attempts >= MAX_FAILED_ATTEMPTS) {
      await this.repo.recordFailedLogin(account.id, 0, new Date(this.now().getTime() + LOCK_DURATION_MS));
    } else {
      await this.repo.recordFailedLogin(account.id, attempts, account.lockedUntil);
    }
  }
}

function required(field: string, value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) throw validationError(field, 'REQUIRED');
  return trimmed;
}

const invalidCredentials = () =>
  new GraphQLError(t('errors.auth.invalidCredentials'), { extensions: { code: 'UNAUTHENTICATED' } });

const conflict = (field: string, message: string) =>
  new GraphQLError(message, { extensions: { code: 'CONFLICT', details: { field } } });

function toUser(a: AuthAccount): AuthUser {
  return {
    id: a.id,
    publicId: a.publicId,
    username: a.username,
    email: a.email,
    fullName: a.fullName,
    emailVerified: a.emailVerifiedAt != null,
    roles: a.roles,
  };
}
