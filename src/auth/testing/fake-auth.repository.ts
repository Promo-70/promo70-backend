import type { Tx } from '../../common/transaction.js';
import type {
  AuthAccount,
  AuthAuditRecord,
  AuthRepository,
  AuthUser,
  NewAccount,
  UnverifiedAccountMatch,
} from '../auth.repository.js';

export interface FakeUserToken {
  userId: bigint;
  tokenType: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  createdAt: Date;
}

/** In-memory accounts, tokens, and audit records to test AuthService without a database. */
export class FakeAuthRepository implements AuthRepository {
  accounts: AuthAccount[] = [];
  tokens: FakeUserToken[] = [];
  audits: AuthAuditRecord[] = [];
  private nextId = 1n;

  async findAccountByLogin(login: string) {
    const key = login.toLowerCase();
    return this.accounts.find((a) => a.isActive && (a.email === key || a.username === key)) ?? null;
  }

  async findUserByPublicId(publicId: string) {
    const account = this.accounts.find((a) => a.isActive && a.publicId === publicId);
    return account ? toUser(account) : null;
  }

  async findTaken(email: string, username: string) {
    return {
      email: this.accounts.some((a) => a.email === email),
      username: this.accounts.some((a) => a.username === username),
    };
  }

  async createAccount(data: NewAccount) {
    const id = this.nextId++;
    const account: AuthAccount = {
      ...data,
      id,
      publicId: `00000000-0000-7000-8000-${id.toString().padStart(12, '0')}`,
      isActive: true,
      failedAttempts: 0,
      lockedUntil: null,
      emailVerifiedAt: null,
      passwordUpdatedAt: new Date(0),
      roles: [],
    };
    this.accounts.push(account);
    return account;
  }

  async recordFailedLogin(userId: bigint, failedAttempts: number, lockedUntil: Date | null) {
    Object.assign(this.byId(userId), { failedAttempts, lockedUntil });
  }

  async recordSuccessfulLogin(userId: bigint, _at: Date, newPasswordHash?: string) {
    const account = this.byId(userId);
    Object.assign(account, { failedAttempts: 0, lockedUntil: null });
    if (newPasswordHash) account.passwordHash = newPasswordHash;
  }

  async createVerificationToken(
    userId: bigint,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
  ): Promise<void> {
    for (const token of this.tokens) {
      if (token.userId === userId && token.tokenType === 'EMAIL_VERIFICATION' && token.usedAt === null) {
        token.usedAt = now;
      }
    }
    this.tokens.push({
      userId,
      tokenType: 'EMAIL_VERIFICATION',
      tokenHash,
      expiresAt,
      usedAt: null,
      createdAt: now,
    });
  }

  async consumeVerificationToken(
    tokenHash: string,
    now: Date,
  ): Promise<{ userId: bigint; userPublicId: string } | null> {
    const token = this.tokens.find(
      (t) => t.tokenHash === tokenHash && t.tokenType === 'EMAIL_VERIFICATION',
    );
    if (!token || token.usedAt !== null || token.expiresAt <= now) {
      return null;
    }
    const account = this.accounts.find((a) => a.id === token.userId && a.isActive);
    if (!account) {
      return null;
    }
    token.usedAt = now;
    return { userId: account.id, userPublicId: account.publicId };
  }

  async findUnverifiedByEmail(email: string): Promise<UnverifiedAccountMatch | null> {
    const key = email.toLowerCase();
    const account = this.accounts.find(
      (a) => a.isActive && a.email === key && a.emailVerifiedAt === null,
    );
    if (!account) return null;
    const latest = this.tokens
      .filter((t) => t.userId === account.id && t.tokenType === 'EMAIL_VERIFICATION')
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    return {
      account,
      lastTokenCreatedAt: latest?.createdAt ?? null,
    };
  }

  async markEmailVerified(userId: bigint, at: Date): Promise<void> {
    this.byId(userId).emailVerifiedAt = at;
  }

  async findActiveByEmailForReset(email: string): Promise<UnverifiedAccountMatch | null> {
    const key = email.toLowerCase();
    const account = this.accounts.find((a) => a.isActive && a.email === key);
    if (!account) return null;
    const latest = this.tokens
      .filter((t) => t.userId === account.id && t.tokenType === 'PASSWORD_RESET')
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
    return {
      account,
      lastTokenCreatedAt: latest?.createdAt ?? null,
    };
  }

  async createPasswordResetToken(
    userId: bigint,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
  ): Promise<void> {
    for (const token of this.tokens) {
      if (token.userId === userId && token.tokenType === 'PASSWORD_RESET' && token.usedAt === null) {
        token.usedAt = now;
      }
    }
    this.tokens.push({
      userId,
      tokenType: 'PASSWORD_RESET',
      tokenHash,
      expiresAt,
      usedAt: null,
      createdAt: now,
    });
  }

  async consumePasswordResetToken(
    tokenHash: string,
    now: Date,
  ): Promise<{ userId: bigint; userPublicId: string } | null> {
    const token = this.tokens.find(
      (t) => t.tokenHash === tokenHash && t.tokenType === 'PASSWORD_RESET',
    );
    if (!token || token.usedAt !== null || token.expiresAt <= now) {
      return null;
    }
    const account = this.accounts.find((a) => a.id === token.userId && a.isActive);
    if (!account) {
      return null;
    }
    token.usedAt = now;
    return { userId: account.id, userPublicId: account.publicId };
  }

  async updatePasswordAfterReset(
    userId: bigint,
    passwordHash: string,
    at: Date,
  ): Promise<void> {
    const account = this.byId(userId);
    Object.assign(account, {
      passwordHash,
      passwordUpdatedAt: at,
      failedAttempts: 0,
      lockedUntil: null,
    });
  }

  async runInTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    const accountsSnapshot = this.accounts.map((a) => ({ ...a, roles: [...a.roles] }));
    const tokensSnapshot = this.tokens.map((t) => ({ ...t }));
    const auditsSnapshot = this.audits.map((a) => ({ ...a }));
    try {
      return await fn(undefined as unknown as Tx);
    } catch (error) {
      this.accounts = accountsSnapshot;
      this.tokens = tokensSnapshot;
      this.audits = auditsSnapshot;
      throw error;
    }
  }

  async recordAudit(entry: AuthAuditRecord): Promise<void> {
    this.audits.push(entry);
  }

  private byId(id: bigint) {
    const account = this.accounts.find((a) => a.id === id);
    if (!account) throw new Error(`Account ${id} is not loaded in the fake`);
    return account;
  }
}

function toUser(a: AuthAccount): AuthUser {
  return {
    id: a.id,
    publicId: a.publicId,
    username: a.username,
    email: a.email,
    fullName: a.fullName,
    emailVerified: a.emailVerifiedAt != null,
    passwordUpdatedAt: a.passwordUpdatedAt ?? null,
    roles: a.roles,
  };
}
