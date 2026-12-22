import type { Tx } from '../common/transaction.js';

/** The signed-in user, loaded on every authenticated request (roles are read here, never from the token). */
export interface AuthUser {
  id: bigint;
  publicId: string;
  username: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  passwordUpdatedAt?: Date | null;
  /** Role codes, e.g. VENDEDOR. Empty for customers who registered themselves. */
  roles: string[];
  /** The user's partner record (GC-04): the customer their quotes and orders belong to. */
  partnerId?: bigint | null;
}

/** A user with the credential data sign-in needs. */
export interface AuthAccount extends Omit<AuthUser, 'emailVerified'> {
  isActive: boolean;
  passwordHash: string | null;
  failedAttempts: number;
  lockedUntil: Date | null;
  emailVerifiedAt: Date | null;
}

export interface NewAccount {
  username: string;
  email: string;
  fullName: string;
  passwordHash: string;
}

export interface UnverifiedAccountMatch {
  account: AuthAccount;
  lastTokenCreatedAt: Date | null;
}

export interface AuthAuditRecord {
  userId: bigint;
  userPublicId: string;
  action: 'UPDATE' | 'LOGIN';
  newValues?: object | null;
  reason: string;
  traceId: string;
}

/** Data AuthService needs from the database. The Prisma implementation is in prisma-auth.repository.ts. */
export interface AuthRepository {
  /** Active account whose email or username equals `login` (already lowercased). */
  findAccountByLogin(login: string): Promise<AuthAccount | null>;
  /** Active user by public id (the token subject). */
  findUserByPublicId(publicId: string): Promise<AuthUser | null>;
  /** Whether the email or the username already belongs to an account. */
  findTaken(email: string, username: string): Promise<{ email: boolean; username: boolean }>;
  /** Creates the user and its credentials. */
  createAccount(data: NewAccount, tx?: Tx): Promise<AuthAccount>;
  recordFailedLogin(
    userId: bigint,
    failedAttempts: number,
    lockedUntil: Date | null,
    tx?: Tx,
  ): Promise<void>;
  /** Resets failed attempts and the lock, stamps the sign-in, and stores a rehashed password when given. */
  recordSuccessfulLogin(userId: bigint, at: Date, newPasswordHash?: string): Promise<void>;
  /** Invalidates any active EMAIL_VERIFICATION tokens for the user and inserts the new hashed token. */
  createVerificationToken(
    userId: bigint,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
    tx?: Tx,
  ): Promise<void>;
  /** Atomically consumes an unused, unexpired EMAIL_VERIFICATION token by its SHA-256 hex hash. */
  consumeVerificationToken(
    tokenHash: string,
    now: Date,
    tx?: Tx,
  ): Promise<{ userId: bigint; userPublicId: string } | null>;
  /** Finds an active account whose email is not yet verified, plus the timestamp of its latest token. */
  findUnverifiedByEmail(email: string): Promise<UnverifiedAccountMatch | null>;
  /** Sets `UserSecurity.emailVerifiedAt` for the user. */
  markEmailVerified(userId: bigint, at: Date, tx?: Tx): Promise<void>;
  /** Finds an active account by email plus the timestamp of its latest PASSWORD_RESET token. */
  findActiveByEmailForReset(email: string): Promise<UnverifiedAccountMatch | null>;
  /** Invalidates any active PASSWORD_RESET tokens for the user and inserts the new hashed token. */
  createPasswordResetToken(
    userId: bigint,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
    tx?: Tx,
  ): Promise<void>;
  /** Atomically consumes an unused, unexpired PASSWORD_RESET token for an active user. */
  consumePasswordResetToken(
    tokenHash: string,
    now: Date,
    tx?: Tx,
  ): Promise<{ userId: bigint; userPublicId: string } | null>;
  /** Updates password hash, stamps passwordUpdatedAt, and clears failed attempts / lockout. */
  updatePasswordAfterReset(
    userId: bigint,
    passwordHash: string,
    at: Date,
    tx?: Tx,
  ): Promise<void>;
  /** Runs a multi-step write inside a single database transaction (TransactionService). */
  runInTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** Records an audit log entry inside the active transaction (without email or token). */
  recordAudit(entry: AuthAuditRecord, tx?: Tx): Promise<void>;
}

export const AUTH_REPOSITORY = Symbol('AUTH_REPOSITORY');
