import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_RECORDER, type AuditRecorder } from '../common/audit.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AuthAccount,
  AuthAuditRecord,
  AuthRepository,
  AuthUser,
  NewAccount,
  UnverifiedAccountMatch,
} from './auth.repository.js';

const ACCOUNT_SELECT = {
  id: true,
  publicId: true,
  username: true,
  email: true,
  fullName: true,
  isActive: true,
  partnerId: true,
  userSecurity: {
    select: {
      passwordHash: true,
      failedAttempts: true,
      lockedUntil: true,
      emailVerifiedAt: true,
      passwordUpdatedAt: true,
    },
  },
  userRolesAsUser: { where: { role: { isActive: true } }, select: { role: { select: { code: true } } } },
} as const;

type AccountRow = {
  id: bigint;
  publicId: string;
  username: string;
  email: string;
  fullName: string;
  isActive: boolean;
  partnerId: bigint | null;
  userSecurity: {
    passwordHash: string;
    failedAttempts: number;
    lockedUntil: Date | null;
    emailVerifiedAt: Date | null;
    passwordUpdatedAt: Date;
  } | null;
  userRolesAsUser: { role: { code: string } }[];
};

@Injectable()
export class PrismaAuthRepository implements AuthRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly txService: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  private db(tx?: Tx) {
    return tx ?? this.prisma;
  }

  async findAccountByLogin(login: string): Promise<AuthAccount | null> {
    const row = await this.prisma.user.findFirst({
      where: { isActive: true, OR: [{ email: { equals: login, mode: 'insensitive' } }, { username: { equals: login, mode: 'insensitive' } }] },
      select: ACCOUNT_SELECT,
    });
    return row ? toAccount(row) : null;
  }

  async findUserByPublicId(publicId: string): Promise<AuthUser | null> {
    const row = await this.prisma.user.findFirst({ where: { publicId, isActive: true }, select: ACCOUNT_SELECT });
    if (!row) return null;
    const { isActive: _a, passwordHash: _p, failedAttempts: _f, lockedUntil: _l, emailVerifiedAt, ...user } = toAccount(row);
    return { ...user, emailVerified: emailVerifiedAt != null };
  }

  async findTaken(email: string, username: string) {
    const rows = await this.prisma.user.findMany({
      where: { OR: [{ email: { equals: email, mode: 'insensitive' } }, { username: { equals: username, mode: 'insensitive' } }] },
      select: { email: true, username: true },
    });
    return {
      email: rows.some((r) => r.email.toLowerCase() === email),
      username: rows.some((r) => r.username.toLowerCase() === username),
    };
  }

  async createAccount(data: NewAccount, tx?: Tx): Promise<AuthAccount> {
    const row = await this.db(tx).user.create({
      data: {
        username: data.username,
        email: data.email,
        fullName: data.fullName,
        userSecurity: { create: { passwordHash: data.passwordHash } },
      },
      select: ACCOUNT_SELECT,
    });
    return toAccount(row);
  }

  async recordFailedLogin(
    userId: bigint,
    failedAttempts: number,
    lockedUntil: Date | null,
    tx?: Tx,
  ) {
    await this.db(tx).userSecurity.update({ where: { userId }, data: { failedAttempts, lockedUntil } });
  }

  async recordSuccessfulLogin(userId: bigint, at: Date, newPasswordHash?: string) {
    await this.prisma.userSecurity.update({
      where: { userId },
      data: {
        failedAttempts: 0,
        lockedUntil: null,
        lastLoginAt: at,
        ...(newPasswordHash ? { passwordHash: newPasswordHash, passwordUpdatedAt: at } : {}),
      },
    });
  }

  async createVerificationToken(
    userId: bigint,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
    tx?: Tx,
  ): Promise<void> {
    const client = this.db(tx);
    await client.userToken.updateMany({
      where: { userId, tokenType: 'EMAIL_VERIFICATION', usedAt: null },
      data: { usedAt: now },
    });
    await client.userToken.create({
      data: {
        userId,
        tokenType: 'EMAIL_VERIFICATION',
        tokenHash,
        expiresAt,
      },
    });
  }

  async consumeVerificationToken(
    tokenHash: string,
    now: Date,
    tx?: Tx,
  ): Promise<{ userId: bigint; userPublicId: string } | null> {
    const client = this.db(tx);
    const token = await client.userToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        tokenType: true,
        expiresAt: true,
        usedAt: true,
        user: { select: { publicId: true, isActive: true } },
      },
    });
    if (
      !token ||
      token.tokenType !== 'EMAIL_VERIFICATION' ||
      token.usedAt !== null ||
      token.expiresAt <= now ||
      !token.user.isActive
    ) {
      return null;
    }

    const updated = await client.userToken.updateMany({
      where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (updated.count !== 1) {
      return null;
    }

    return { userId: token.userId, userPublicId: token.user.publicId };
  }

  async findUnverifiedByEmail(email: string): Promise<UnverifiedAccountMatch | null> {
    const row = await this.prisma.user.findFirst({
      where: {
        isActive: true,
        email: { equals: email, mode: 'insensitive' },
        userSecurity: { is: { emailVerifiedAt: null } },
      },
      select: {
        ...ACCOUNT_SELECT,
        userTokens: {
          where: { tokenType: 'EMAIL_VERIFICATION' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { createdAt: true },
        },
      },
    });
    if (!row) return null;
    return {
      account: toAccount(row),
      lastTokenCreatedAt: row.userTokens[0]?.createdAt ?? null,
    };
  }

  async markEmailVerified(userId: bigint, at: Date, tx?: Tx): Promise<void> {
    await this.db(tx).userSecurity.update({
      where: { userId },
      data: { emailVerifiedAt: at },
    });
  }

  async findActiveByEmailForReset(email: string): Promise<UnverifiedAccountMatch | null> {
    const row = await this.prisma.user.findFirst({
      where: {
        isActive: true,
        email: { equals: email, mode: 'insensitive' },
        userSecurity: { isNot: null },
      },
      select: {
        ...ACCOUNT_SELECT,
        userTokens: {
          where: { tokenType: 'PASSWORD_RESET' },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { createdAt: true },
        },
      },
    });
    if (!row) return null;
    return {
      account: toAccount(row),
      lastTokenCreatedAt: row.userTokens[0]?.createdAt ?? null,
    };
  }

  async createPasswordResetToken(
    userId: bigint,
    tokenHash: string,
    expiresAt: Date,
    now: Date,
    tx?: Tx,
  ): Promise<void> {
    const client = this.db(tx);
    await client.userToken.updateMany({
      where: { userId, tokenType: 'PASSWORD_RESET', usedAt: null },
      data: { usedAt: now },
    });
    await client.userToken.create({
      data: {
        userId,
        tokenType: 'PASSWORD_RESET',
        tokenHash,
        expiresAt,
      },
    });
  }

  async consumePasswordResetToken(
    tokenHash: string,
    now: Date,
    tx?: Tx,
  ): Promise<{ userId: bigint; userPublicId: string } | null> {
    const client = this.db(tx);
    const token = await client.userToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        tokenType: true,
        expiresAt: true,
        usedAt: true,
        user: { select: { publicId: true, isActive: true } },
      },
    });
    if (
      !token ||
      token.tokenType !== 'PASSWORD_RESET' ||
      token.usedAt !== null ||
      token.expiresAt <= now ||
      !token.user.isActive
    ) {
      return null;
    }

    const updated = await client.userToken.updateMany({
      where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (updated.count !== 1) {
      return null;
    }

    return { userId: token.userId, userPublicId: token.user.publicId };
  }

  async updatePasswordAfterReset(
    userId: bigint,
    passwordHash: string,
    at: Date,
    tx?: Tx,
  ): Promise<void> {
    await this.db(tx).userSecurity.update({
      where: { userId },
      data: {
        passwordHash,
        passwordUpdatedAt: at,
        failedAttempts: 0,
        lockedUntil: null,
      },
    });
  }

  runInTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.txService.run(fn);
  }

  async recordAudit(entry: AuthAuditRecord, tx?: Tx): Promise<void> {
    const client = tx ?? (this.prisma as unknown as Tx);
    await this.audit.record(
      { userId: entry.userId, traceId: entry.traceId },
      {
        action: entry.action,
        entityName: 'User',
        entityPublicId: entry.userPublicId,
        newValues: entry.newValues,
        reason: entry.reason,
      },
      client,
    );
  }
}

function toAccount(row: AccountRow): AuthAccount {
  return {
    id: row.id,
    publicId: row.publicId,
    username: row.username,
    email: row.email,
    fullName: row.fullName,
    isActive: row.isActive,
    passwordHash: row.userSecurity?.passwordHash ?? null,
    failedAttempts: row.userSecurity?.failedAttempts ?? 0,
    lockedUntil: row.userSecurity?.lockedUntil ?? null,
    emailVerifiedAt: row.userSecurity?.emailVerifiedAt ?? null,
    passwordUpdatedAt: row.userSecurity?.passwordUpdatedAt ?? null,
    roles: row.userRolesAsUser.map((r) => r.role.code),
    partnerId: row.partnerId,
  };
}
