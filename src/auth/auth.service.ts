import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AuthenticationStorage,
  PasswordHasher,
  RefreshTokenError,
  TokenService,
  type TokenPair,
} from '@nestjs/authentication';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { validationError } from '../common/validation-error.js';
import { DEFAULT_REFRESH_TOKEN_TTL, parseDurationMs } from '../config/env.validation.js';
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
export type TokenManager = Pick<TokenService, 'issue' | 'refresh' | 'revoke' | 'revokeAll'>;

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

export interface AuthTokenPair extends TokenPair {
  refreshExpiresIn: number;
}

export interface AuthResult {
  tokens: AuthTokenPair;
  user: AuthUser;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly refreshExpiresIn: number;

  /** Clock, replaced in tests. */
  now = () => new Date();

  constructor(
    @Inject(AUTH_REPOSITORY) private readonly repo: AuthRepository,
    private readonly hasher: PasswordHasher,
    @Inject(TokenService) private readonly tokens: TokenManager,
    @Optional() private readonly rbac?: RbacService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly storage?: AuthenticationStorage,
  ) {
    const rawRefreshTtl =
      this.config?.get<string | number>('AUTH_REFRESH_TOKEN_TTL') ?? DEFAULT_REFRESH_TOKEN_TTL;
    this.refreshExpiresIn = Math.floor(
      parseDurationMs(rawRefreshTtl, 'AUTH_REFRESH_TOKEN_TTL') / 1000,
    );
  }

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

  /**
   * Rotates a valid refresh token, returning a new access + refresh token pair.
   * Refuses inactive/deleted users (RF-08) and revokes the whole family on reuse (RF-03).
   */
  async refreshToken(token: string): Promise<AuthResult> {
    const presented = required('token', token);
    let loadedUser: AuthUser | null = null;

    const pair = await this.runTokenOp('refresh', () =>
      this.tokens.refresh(presented, {
        claims: async (current, userId) => {
          // Runs before spending the token: an inactive/deleted user is rejected without causing a reuse event.
          const user = await this.repo.findUserByPublicId(userId);
          if (!user) {
            throw invalidRefreshTokenError();
          }
          loadedUser = user;
          return current;
        },
      }),
    );

    if (!loadedUser) {
      throw invalidRefreshTokenError();
    }

    return {
      tokens: { ...pair, refreshExpiresIn: this.refreshExpiresIn },
      user: loadedUser,
    };
  }

  /**
   * Signs out a single session by revoking its refresh-token family (RF-05).
   * Verifies the token belongs to the signed-in user before revoking.
   */
  async logout(refreshToken: string, user: AuthUser): Promise<boolean> {
    const presented = required('refreshToken', refreshToken);

    return this.runTokenOp('logout', async () => {
      if (this.storage) {
        const record = await this.storage.refreshTokens.getRefreshToken(hashToken(presented));
        if (!record || record.userId !== user.publicId) {
          return false;
        }
      }
      return this.tokens.revoke(presented);
    });
  }

  /** Signs out all active sessions of the authenticated user across devices (RF-06). */
  async logoutAll(user: AuthUser): Promise<boolean> {
    await this.runTokenOp('logoutAll', () => this.tokens.revokeAll(user.publicId));
    return true;
  }

  /** Revokes all refresh token families after a user changes their password (RF-07). */
  async onPasswordChanged(userPublicId: string): Promise<void> {
    await this.runTokenOp('onPasswordChanged', () => this.tokens.revokeAll(userPublicId));
  }

  /** Revokes all refresh token families and invalidates cached permissions on deactivation (RF-07). */
  async onUserDeactivated(userPublicId: string): Promise<void> {
    await this.runTokenOp('onUserDeactivated', () => this.tokens.revokeAll(userPublicId));
    await this.rbac?.invalidateUser(userPublicId);
  }

  private async signIn(account: AuthAccount): Promise<AuthResult> {
    const pair = await this.runTokenOp('issue', () =>
      this.tokens.issue(account.publicId, { method: 'password' }),
    );
    await this.rbac?.warmUserPermissions(account.publicId);
    return {
      tokens: { ...pair, refreshExpiresIn: this.refreshExpiresIn },
      user: toUser(account),
    };
  }

  private async recordFailure(account: AuthAccount) {
    const attempts = account.failedAttempts + 1;
    if (attempts >= MAX_FAILED_ATTEMPTS) {
      await this.repo.recordFailedLogin(account.id, 0, new Date(this.now().getTime() + LOCK_DURATION_MS));
      try {
        await this.tokens.revokeAll(account.publicId);
      } catch (error) {
        this.logger.error(
          `Failed to revoke sessions after account lock (userId=${account.publicId}): ${(error as Error).message}`,
        );
      }
    } else {
      await this.repo.recordFailedLogin(account.id, attempts, account.lockedUntil);
    }
  }

  private async runTokenOp<T>(operation: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof GraphQLError) {
        throw error;
      }
      if (error instanceof RefreshTokenError) {
        throw mapRefreshTokenError(error);
      }
      this.logger.error(`Refresh token store failed during ${operation}: ${(error as Error).message}`);
      throw new GraphQLError(t('errors.auth.serviceUnavailable'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
      });
    }
  }
}

function hashToken(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

function mapRefreshTokenError(error: RefreshTokenError): GraphQLError {
  switch (error.reason) {
    case 'reused':
      return new GraphQLError(t('errors.auth.refreshTokenReused'), {
        extensions: { code: 'UNAUTHENTICATED', reason: 'REUSED' },
      });
    case 'expired':
      return new GraphQLError(t('errors.auth.refreshTokenExpired'), {
        extensions: { code: 'UNAUTHENTICATED', reason: 'EXPIRED' },
      });
    default:
      return invalidRefreshTokenError();
  }
}

function invalidRefreshTokenError(): GraphQLError {
  return new GraphQLError(t('errors.auth.invalidRefreshToken'), {
    extensions: { code: 'UNAUTHENTICATED', reason: 'INVALID' },
  });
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
