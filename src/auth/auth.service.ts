import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type OnApplicationShutdown, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AuthenticationStorage,
  JwtSigner,
  PasswordHasher,
  RefreshTokenError,
  TokenService,
  type Duration,
  type TokenPair,
} from '@nestjs/authentication';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import type { Redis } from 'ioredis';
import { validationError } from '../common/validation-error.js';
import {
  DEFAULT_BACKOFFICE_ACCESS_TOKEN_TTL,
  DEFAULT_EMAIL_RESEND_COOLDOWN,
  DEFAULT_EMAIL_VERIFICATION_PATH,
  DEFAULT_EMAIL_VERIFICATION_TTL,
  DEFAULT_PASSWORD_RESET_COOLDOWN,
  DEFAULT_PASSWORD_RESET_PATH,
  DEFAULT_PASSWORD_RESET_TTL,
  DEFAULT_REFRESH_TOKEN_TTL,
  DEFAULT_WEB_PUBLIC_URL,
  parseDurationMs,
} from '../config/env.validation.js';
import '../i18n/translations.js';
import { MailService } from '../mail/mail.service.js';
import { RbacService } from '../rbac/rbac.service.js';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import { AUTH_REPOSITORY, type AuthAccount, type AuthRepository, type AuthUser } from './auth.repository.js';
import { AuthClient } from './auth.types.js';
import { SessionActivityService, sessionIdleError } from './session-activity.service.js';

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_DURATION_MS = 15 * 60 * 1000;

export const USERNAME = /^[a-z0-9._-]{3,50}$/;
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

/** The part of TokenService AuthService uses. */
export type TokenManager = Pick<TokenService, 'issue' | 'refresh' | 'revoke' | 'revokeAll'>;

/** The part of MailService AuthService uses. */
export type AuthMailer = Pick<MailService, 'send'>;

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
  /** Client environment (WEB, MOBILE, BACKOFFICE). Defaults to WEB. */
  client?: AuthClient | null;
}

export interface AuthTokenPair extends TokenPair {
  refreshExpiresIn: number;
}

export interface AuthResult {
  tokens: AuthTokenPair;
  user: AuthUser;
}

export interface RegisterOutcome {
  user: AuthUser;
  verificationSent: boolean;
}

@Injectable()
export class AuthService implements OnApplicationShutdown {
  private readonly logger = new Logger(AuthService.name);
  private readonly refreshExpiresIn: number;
  private readonly backofficeAccessExpiresIn: number;
  private readonly backofficeSigner?: JwtSigner;
  /** Web and mobile access tokens, re-signed with the session's family id so a logout ends them (PL-02). */
  private readonly sessionSigner?: JwtSigner;
  private readonly emailVerificationTtlMs: number;
  private readonly emailResendCooldownMs: number;
  private readonly passwordResetTtlMs: number;
  private readonly passwordResetCooldownMs: number;
  private readonly webPublicUrl: string;
  private readonly emailVerificationPath: string;
  private readonly passwordResetPath: string;
  private readonly pendingMails = new Set<Promise<unknown>>();

  /** Clock, replaced in tests. */
  now = () => new Date();

  constructor(
    @Inject(AUTH_REPOSITORY) private readonly repo: AuthRepository,
    private readonly hasher: PasswordHasher,
    @Inject(TokenService) private readonly tokens: TokenManager,
    @Optional() private readonly rbac?: RbacService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly storage?: AuthenticationStorage,
    @Optional() @Inject(MailService) private readonly mail?: AuthMailer,
    @Optional() private readonly activity?: SessionActivityService,
    @Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis | null,
  ) {
    const rawRefreshTtl =
      this.config?.get<string | number>('AUTH_REFRESH_TOKEN_TTL') ?? DEFAULT_REFRESH_TOKEN_TTL;
    this.refreshExpiresIn = Math.floor(
      parseDurationMs(rawRefreshTtl, 'AUTH_REFRESH_TOKEN_TTL') / 1000,
    );

    const rawBackofficeAccessTtl =
      this.config?.get<string | number>('AUTH_BACKOFFICE_ACCESS_TOKEN_TTL') ??
      DEFAULT_BACKOFFICE_ACCESS_TOKEN_TTL;
    this.backofficeAccessExpiresIn = Math.floor(
      parseDurationMs(rawBackofficeAccessTtl, 'AUTH_BACKOFFICE_ACCESS_TOKEN_TTL') / 1000,
    );
    const accessKey = this.config?.get<string>('AUTH_ACCESS_TOKEN_KEY');
    if (accessKey) {
      this.backofficeSigner = new JwtSigner({
        key: accessKey,
        ttl: rawBackofficeAccessTtl as Duration,
        issuer: 'karsys',
      });
      this.sessionSigner = new JwtSigner({
        key: accessKey,
        ttl: (this.config?.get<string>('AUTH_ACCESS_TOKEN_TTL') ?? '1h') as Duration,
        issuer: 'karsys',
      });
    }

    const rawVerificationTtl =
      this.config?.get<string | number>('EMAIL_VERIFICATION_TTL') ?? DEFAULT_EMAIL_VERIFICATION_TTL;
    this.emailVerificationTtlMs = parseDurationMs(rawVerificationTtl, 'EMAIL_VERIFICATION_TTL');

    const rawResendCooldown =
      this.config?.get<string | number>('EMAIL_RESEND_COOLDOWN') ?? DEFAULT_EMAIL_RESEND_COOLDOWN;
    this.emailResendCooldownMs = parseDurationMs(
      rawResendCooldown,
      'EMAIL_RESEND_COOLDOWN',
      true,
    );

    const rawResetTtl =
      this.config?.get<string | number>('PASSWORD_RESET_TTL') ?? DEFAULT_PASSWORD_RESET_TTL;
    this.passwordResetTtlMs = parseDurationMs(rawResetTtl, 'PASSWORD_RESET_TTL');

    const rawResetCooldown =
      this.config?.get<string | number>('PASSWORD_RESET_COOLDOWN') ??
      DEFAULT_PASSWORD_RESET_COOLDOWN;
    this.passwordResetCooldownMs = parseDurationMs(
      rawResetCooldown,
      'PASSWORD_RESET_COOLDOWN',
      true,
    );

    this.webPublicUrl = (
      this.config?.get<string>('WEB_PUBLIC_URL') ?? DEFAULT_WEB_PUBLIC_URL
    ).replace(/\/+$/, '');
    const configuredPath =
      this.config?.get<string>('EMAIL_VERIFICATION_PATH') ?? DEFAULT_EMAIL_VERIFICATION_PATH;
    this.emailVerificationPath = configuredPath.startsWith('/')
      ? configuredPath
      : `/${configuredPath}`;

    const configuredResetPath =
      this.config?.get<string>('PASSWORD_RESET_PATH') ?? DEFAULT_PASSWORD_RESET_PATH;
    this.passwordResetPath = configuredResetPath.startsWith('/')
      ? configuredResetPath
      : `/${configuredResetPath}`;
  }

  /** Waits for emails still being sent, after the HTTP server closed (no new request adds one). */
  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled([...this.pendingMails]);
  }

  /**
   * Public sign-up: creates a customer account pending email confirmation,
   * stores a hashed verification token in the same transaction, and sends the email after commit.
   */
  async register(input: RegisterInput): Promise<RegisterOutcome> {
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

    const passwordHash = await this.hasher.hash(password);
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashVerificationToken(rawToken);
    const now = this.now();
    const expiresAt = new Date(now.getTime() + this.emailVerificationTtlMs);

    const account = await this.repo.runInTransaction(async (tx) => {
      const created = await this.repo.createAccount(
        { username, email, fullName, passwordHash },
        tx,
      );
      await this.repo.createVerificationToken(created.id, tokenHash, expiresAt, now, tx);
      return created;
    });

    const verificationSent = await this.sendVerificationEmail(account, rawToken);
    return { user: toUser(account), verificationSent };
  }

  /**
   * Confirms an account's email address using the one-time token from the verification link.
   * Marks the token used, stamps `emailVerifiedAt`, and records an audit entry in one transaction.
   */
  async verifyEmail(token: string, traceId: string = randomUUID()): Promise<boolean> {
    const rawToken = (token ?? '').trim();
    if (!rawToken) {
      throw invalidVerificationTokenError();
    }

    const tokenHash = hashVerificationToken(rawToken);
    const now = this.now();

    await this.repo.runInTransaction(async (tx) => {
      const consumed = await this.repo.consumeVerificationToken(tokenHash, now, tx);
      if (!consumed) {
        throw invalidVerificationTokenError();
      }
      await this.repo.markEmailVerified(consumed.userId, now, tx);
      await this.repo.recordAudit(
        {
          userId: consumed.userId,
          userPublicId: consumed.userPublicId,
          action: 'UPDATE',
          reason: 'Email address verified',
          traceId,
        },
        tx,
      );
    });

    return true;
  }

  /**
   * Re-sends a confirmation link for an unverified account without revealing whether the
   * email exists or is already verified. Enforces a per-account resend cooldown.
   */
  async resendVerificationEmail(email: string, traceId: string = randomUUID()): Promise<boolean> {
    const normalized = (email ?? '').trim().toLowerCase();
    if (!normalized || !EMAIL.test(normalized)) {
      return true;
    }

    const match = await this.repo.findUnverifiedByEmail(normalized);
    if (!match) {
      return true;
    }

    const now = this.now();
    if (
      match.lastTokenCreatedAt &&
      now.getTime() - match.lastTokenCreatedAt.getTime() < this.emailResendCooldownMs
    ) {
      return true;
    }

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashVerificationToken(rawToken);
    const expiresAt = new Date(now.getTime() + this.emailVerificationTtlMs);

    await this.repo.runInTransaction(async (tx) => {
      await this.repo.createVerificationToken(match.account.id, tokenHash, expiresAt, now, tx);
      await this.repo.recordAudit(
        {
          userId: match.account.id,
          userPublicId: match.account.publicId,
          action: 'UPDATE',
          reason: 'Verification email resent',
          traceId,
        },
        tx,
      );
    });

    // Fire-and-forget after commit so SMTP latency never leaks which emails are unverified accounts.
    this.dispatchInBackground(this.sendVerificationEmail(match.account, rawToken));
    return true;
  }

  /**
   * Public password-reset request (PL-15). Always returns `true` for valid emails
   * without revealing whether the account exists or is active, and dispatches the
   * email asynchronously so response timing does not leak account existence (RT-03).
   */
  async requestPasswordReset(email: string): Promise<boolean> {
    const normalized = required('email', email).toLowerCase();
    if (!EMAIL.test(normalized) || normalized.length > 150) {
      throw validationError('email', 'INVALID');
    }

    const match = await this.repo.findActiveByEmailForReset(normalized);
    if (!match) {
      return true;
    }

    const now = this.now();
    if (
      match.lastTokenCreatedAt &&
      now.getTime() - match.lastTokenCreatedAt.getTime() < this.passwordResetCooldownMs
    ) {
      return true;
    }

    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = hashVerificationToken(rawToken);
    const expiresAt = new Date(now.getTime() + this.passwordResetTtlMs);

    await this.repo.runInTransaction(async (tx) => {
      await this.repo.createPasswordResetToken(match.account.id, tokenHash, expiresAt, now, tx);
    });

    // Fire-and-forget after commit so SMTP latency never leaks whether an account exists (RT-03).
    this.dispatchInBackground(this.sendPasswordResetEmail(match.account, rawToken));

    return true;
  }

  /**
   * Public password reset (PL-15). Validates password rules before consuming the token,
   * updates the password, resets lockout counters, audits `PASSWORD_RESET`, and revokes
   * all refresh token families. If Redis fails, the transaction rolls back and returns
   * `SERVICE_UNAVAILABLE` so the password is not changed without revoking sessions (RT-05).
   */
  async resetPassword(
    token: string,
    newPassword: string,
    traceId: string = randomUUID(),
  ): Promise<boolean> {
    const password = newPassword ?? '';
    if (!password) throw validationError('newPassword', 'REQUIRED');
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) {
      throw validationError('newPassword', 'INVALID');
    }

    const rawToken = (token ?? '').trim();
    if (!rawToken) {
      throw invalidResetTokenError();
    }

    const tokenHash = hashVerificationToken(rawToken);
    const passwordHash = await this.hasher.hash(password);
    const now = this.now();

    await this.repo.runInTransaction(async (tx) => {
      const consumed = await this.repo.consumePasswordResetToken(tokenHash, now, tx);
      if (!consumed) {
        throw invalidResetTokenError();
      }
      // Access tokens carry iat in whole seconds and JwtAuth rejects iat before this second, so
      // rounding up also drops tokens issued earlier in the same second as the reset.
      const cutoff = new Date(Math.ceil((now.getTime() + 1) / 1000) * 1000);
      await this.repo.updatePasswordAfterReset(consumed.userId, passwordHash, cutoff, tx);
      await this.repo.recordAudit(
        {
          userId: consumed.userId,
          userPublicId: consumed.userPublicId,
          action: 'UPDATE',
          reason: 'PASSWORD_RESET',
          traceId,
        },
        tx,
      );
      // Revoke sessions before commit so a Redis failure rolls back the password change (RT-05).
      await this.runTokenOp('resetPassword', () => this.tokens.revokeAll(consumed.userPublicId));
    });

    return true;
  }

  /**
   * Password sign-in with email or username. Unknown accounts, inactive ones and
   * wrong passwords get the same answer, after the same hash check.
   */
  async login(input: LoginInput, traceId: string = randomUUID()): Promise<AuthResult> {
    const login = required('login', input.login).toLowerCase();
    const password = input.password ?? '';
    if (!password) throw validationError('password', 'REQUIRED');

    const account = await this.repo.findAccountByLogin(login);
    const valid = await this.hasher.verify(password, account?.passwordHash ?? undefined);
    const now = this.now();
    const isLocked = Boolean(account?.lockedUntil && account.lockedUntil > now);

    if (!account || !valid) {
      // Do not increment attempts or extend an active lockout on wrong-password guesses (RT-01).
      if (account && !isLocked) {
        await this.recordFailure(account, traceId);
      }
      throw invalidCredentials();
    }
    // Only someone who knows the password learns that the account is locked or unverified.
    if (isLocked) {
      throw new GraphQLError(t('errors.auth.accountLocked'), {
        extensions: { code: 'ACCOUNT_LOCKED', lockedUntil: account.lockedUntil!.toISOString() },
      });
    }
    if (!account.emailVerifiedAt) {
      throw new GraphQLError(t('errors.auth.emailNotVerified'), {
        extensions: { code: 'EMAIL_NOT_VERIFIED' },
      });
    }

    const requested = input.client ?? AuthClient.WEB;
    const isStaff = account.roles.length > 0;
    if (requested === AuthClient.BACKOFFICE && !isStaff) {
      throw new GraphQLError(t('errors.auth.backofficeNotAllowed'), {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    // The client field is chosen by the caller, so staff always get backoffice rules (idle expiry,
    // short access token): otherwise signing in as WEB would skip the PL-14 idle control.
    const client = isStaff ? AuthClient.BACKOFFICE : requested;

    const rehash = this.hasher.needsRehash(account.passwordHash!) ? await this.hasher.hash(password) : undefined;
    await this.repo.recordSuccessfulLogin(account.id, now, rehash);
    return this.signIn(account, client);
  }

  /**
   * Rotates a valid refresh token, returning a new access + refresh token pair.
   * Refuses inactive/deleted users (RF-08), revokes the whole family on reuse (RF-03),
   * and enforces backoffice idle expiration (PL-14 RT-04).
   */
  async refreshToken(token: string): Promise<AuthResult> {
    const presented = required('token', token);
    let loadedUser: AuthUser | null = null;
    let isBackoffice = false;
    let clientClaim: unknown;

    const existingRecord = this.storage
      ? await this.runTokenOp('refresh-lookup', () =>
          this.storage!.refreshTokens.getRefreshToken(hashRefreshToken(presented)),
        )
      : undefined;

    const pair = await this.runTokenOp('refresh', () =>
      this.tokens.refresh(presented, {
        claims: async (current, userId) => {
          // Runs before spending the token: refusals here never trigger a reuse event.
          const user = await this.repo.findUserByPublicId(userId);
          if (!user) {
            throw invalidRefreshTokenError();
          }
          clientClaim = current.client;
          if (current.client === 'backoffice') {
            isBackoffice = true;
            if (!existingRecord?.familyId || !this.activity) {
              throw sessionIdleError();
            }
            await this.activity.touchOrFail(existingRecord.familyId);
          }
          loadedUser = user;
          return current;
        },
      }),
    );

    if (!loadedUser) {
      throw invalidRefreshTokenError();
    }

    let accessToken = pair.accessToken;
    let expiresIn = pair.expiresIn;
    if (isBackoffice && this.backofficeSigner && existingRecord?.familyId) {
      accessToken = this.backofficeSigner.sign({
        sub: (loadedUser as AuthUser).publicId,
        client: 'backoffice',
        fid: existingRecord.familyId,
      });
      expiresIn = this.backofficeAccessExpiresIn;
    } else if (this.sessionSigner && existingRecord?.familyId) {
      accessToken = this.sessionSigner.sign({
        sub: (loadedUser as AuthUser).publicId,
        ...(typeof clientClaim === 'string' ? { client: clientClaim } : {}),
        fid: existingRecord.familyId,
      });
    }

    return {
      tokens: {
        accessToken,
        refreshToken: pair.refreshToken,
        expiresIn,
        refreshExpiresIn: this.refreshExpiresIn,
      },
      user: loadedUser,
    };
  }

  /**
   * Signs out a single session by revoking its refresh-token family (RF-05)
   * and clearing any backoffice idle-activity key (PL-14 RT-04).
   * Verifies the token belongs to the signed-in user before revoking.
   */
  async logout(refreshToken: string, user: AuthUser): Promise<boolean> {
    const presented = required('refreshToken', refreshToken);

    return this.runTokenOp('logout', async () => {
      let familyId: string | undefined;
      if (this.storage) {
        const record = await this.storage.refreshTokens.getRefreshToken(hashRefreshToken(presented));
        if (!record || record.userId !== user.publicId) {
          return false;
        }
        familyId = record.familyId;
      }
      const revoked = await this.tokens.revoke(presented);
      if (familyId) {
        await this.activity?.clear(familyId);
      }
      return revoked;
    });
  }

  /** Signs out all active sessions of the authenticated user across devices (RF-06). */
  async logoutAll(user: AuthUser): Promise<boolean> {
    await this.clearUserActivities(user.publicId);
    await this.runTokenOp('logoutAll', () => this.tokens.revokeAll(user.publicId));
    return true;
  }

  /** Revokes all refresh token families after a user changes their password (RF-07). */
  async onPasswordChanged(userPublicId: string): Promise<void> {
    await this.runTokenOp('onPasswordChanged', () => this.tokens.revokeAll(userPublicId));
  }

  /**
   * Ends every session of a deactivated user (RF-07, PL-16): refresh token families revoked, so
   * their access tokens stop working too, back office activity cleared and cached permissions dropped.
   */
  async onUserDeactivated(userPublicId: string): Promise<void> {
    await this.clearUserActivities(userPublicId);
    await this.runTokenOp('onUserDeactivated', () => this.tokens.revokeAll(userPublicId));
    await this.rbac?.invalidateUser(userPublicId);
  }

  private async sendVerificationEmail(account: AuthAccount, rawToken: string): Promise<boolean> {
    if (!this.mail) {
      return false;
    }
    const url = new URL(this.emailVerificationPath, this.webPublicUrl);
    url.searchParams.set('token', rawToken);

    return this.mail.send({
      to: account.email,
      template: 'email-verification',
      context: {
        fullName: account.fullName,
        verificationUrl: url.toString(),
        expiresInLabel: formatSpanishDuration(this.emailVerificationTtlMs),
      },
    });
  }

  /**
   * Invitation of a new staff account (PL-16): the password reset page, with a longer-lived token,
   * is where the employee chooses a password. Never rejects; false when mail is not configured.
   */
  sendStaffInvitation(
    account: { email: string; fullName: string; username: string },
    rawToken: string,
    ttlMs: number,
  ): Promise<boolean> {
    if (!this.mail) return Promise.resolve(false);
    const url = new URL(this.passwordResetPath, this.webPublicUrl);
    url.searchParams.set('token', rawToken);
    const sent = this.mail.send({
      to: account.email,
      template: 'staff-invitation',
      context: {
        fullName: account.fullName,
        username: account.username,
        setPasswordUrl: url.toString(),
        expiresInLabel: formatSpanishDuration(ttlMs),
      },
    });
    this.dispatchInBackground(sent);
    return sent;
  }

  private async sendPasswordResetEmail(account: AuthAccount, rawToken: string): Promise<boolean> {
    if (!this.mail) {
      return false;
    }
    const url = new URL(this.passwordResetPath, this.webPublicUrl);
    url.searchParams.set('token', rawToken);

    return this.mail.send({
      to: account.email,
      template: 'password-reset',
      context: {
        fullName: account.fullName,
        resetUrl: url.toString(),
        expiresInLabel: formatSpanishDuration(this.passwordResetTtlMs),
      },
    });
  }

  private async signIn(account: AuthAccount, client: AuthClient): Promise<AuthResult> {
    const clientClaim = client.toLowerCase();
    const pair = await this.runTokenOp('issue', () =>
      this.tokens.issue(account.publicId, {
        method: 'password',
        claims: { client: clientClaim },
      }),
    );

    let accessToken = pair.accessToken;
    let expiresIn = pair.expiresIn;

    if (client === AuthClient.BACKOFFICE) {
      const record = this.storage
        ? await this.runTokenOp('issue-lookup', () =>
            this.storage!.refreshTokens.getRefreshToken(hashRefreshToken(pair.refreshToken)),
          )
        : undefined;
      const familyId = record?.familyId ?? randomUUID();
      await this.activity?.recordLogin(familyId);
      if (this.backofficeSigner) {
        accessToken = this.backofficeSigner.sign({
          sub: account.publicId,
          client: 'backoffice',
          fid: familyId,
        });
        expiresIn = this.backofficeAccessExpiresIn;
      }
    } else if (this.sessionSigner && this.storage) {
      const record = await this.runTokenOp('issue-lookup', () =>
        this.storage!.refreshTokens.getRefreshToken(hashRefreshToken(pair.refreshToken)),
      );
      if (record?.familyId)
        accessToken = this.sessionSigner.sign({
          sub: account.publicId,
          client: clientClaim,
          fid: record.familyId,
        });
    }

    await this.rbac?.warmUserPermissions(account.publicId);
    return {
      tokens: {
        accessToken,
        refreshToken: pair.refreshToken,
        expiresIn,
        refreshExpiresIn: this.refreshExpiresIn,
      },
      user: toUser(account),
    };
  }

  private async clearUserActivities(userPublicId: string): Promise<void> {
    if (!this.activity || !this.redis) return;
    try {
      const familyIds = await this.redis.smembers(`auth:rt:user:${userPublicId}`);
      await this.activity.clearMany(familyIds);
    } catch (error) {
      this.logger.error(
        `Failed to list families while clearing activity keys (userId=${userPublicId}): ${(error as Error).message}`,
      );
    }
  }

  private async recordFailure(account: AuthAccount, traceId: string) {
    const attempts = account.failedAttempts + 1;
    if (attempts >= MAX_FAILED_ATTEMPTS) {
      const lockedUntil = new Date(this.now().getTime() + LOCK_DURATION_MS);
      await this.repo.runInTransaction(async (tx) => {
        await this.repo.recordFailedLogin(account.id, 0, lockedUntil, tx);
        await this.repo.recordAudit(
          {
            userId: account.id,
            userPublicId: account.publicId,
            action: 'LOGIN',
            newValues: { lockedUntil: lockedUntil.toISOString() },
            reason: 'ACCOUNT_LOCKED',
            traceId,
          },
          tx,
        );
      });
      await this.clearUserActivities(account.publicId);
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

  /** Sends after the response; tracked so shutdown waits for it. MailService never rejects. */
  private dispatchInBackground(send: Promise<unknown>): void {
    const dispatch = send.finally(() => {
      this.pendingMails.delete(dispatch);
    });
    this.pendingMails.add(dispatch);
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

function hashRefreshToken(value: string): string {
  return createHash('sha256').update(value).digest('base64url');
}

export function hashVerificationToken(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function formatSpanishDuration(ms: number): string {
  const hours = Math.round(ms / 3_600_000);
  if (hours >= 1 && ms % 3_600_000 === 0) {
    return hours === 1 ? '1 hora' : `${hours} horas`;
  }
  const minutes = Math.max(1, Math.round(ms / 60_000));
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`;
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

function invalidVerificationTokenError(): GraphQLError {
  return new GraphQLError(t('errors.auth.invalidVerificationToken'), {
    extensions: { code: 'INVALID_VERIFICATION_TOKEN' },
  });
}

function invalidResetTokenError(): GraphQLError {
  return new GraphQLError(t('errors.auth.invalidResetToken'), {
    extensions: { code: 'UNAUTHENTICATED', reason: 'RESET_LINK_INVALID' },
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
    partnerId: a.partnerId ?? null,
  };
}
