import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthAccount, AuthRepository, AuthUser, NewAccount } from './auth.repository.js';

const ACCOUNT_SELECT = {
  id: true,
  publicId: true,
  username: true,
  email: true,
  fullName: true,
  isActive: true,
  userSecurity: { select: { passwordHash: true, failedAttempts: true, lockedUntil: true, emailVerifiedAt: true } },
  userRolesAsUser: {
    where: { role: { isActive: true } },
    select: {
      role: {
        select: {
          code: true,
          rolePermissions: { select: { permission: { select: { code: true } } } },
        },
      },
    },
  },
} as const;

type AccountRow = {
  id: bigint;
  publicId: string;
  username: string;
  email: string;
  fullName: string;
  isActive: boolean;
  userSecurity: { passwordHash: string; failedAttempts: number; lockedUntil: Date | null; emailVerifiedAt: Date | null } | null;
  userRolesAsUser: { role: { code: string; rolePermissions: { permission: { code: string } }[] } }[];
};

@Injectable()
export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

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

  async createAccount(data: NewAccount): Promise<AuthAccount> {
    const row = await this.prisma.user.create({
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

  async recordFailedLogin(userId: bigint, failedAttempts: number, lockedUntil: Date | null) {
    await this.prisma.userSecurity.update({ where: { userId }, data: { failedAttempts, lockedUntil } });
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
    roles: row.userRolesAsUser.map((r) => r.role.code),
    permissions: [
      ...new Set(row.userRolesAsUser.flatMap((r) => r.role.rolePermissions.map((rp) => rp.permission.code))),
    ],
  };
}
