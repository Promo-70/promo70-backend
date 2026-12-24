import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthUser } from '../auth/auth.repository.js';
import type { Tx } from '../common/transaction.js';
import { DEFAULT_RBAC_CACHE_TTL } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { type CacheStamp, PERMISSION_CACHE, type PermissionCache } from './cache/permission-cache.interface.js';
import type { RbacContext } from './rbac.types.js';
import { matchesPermission } from './wildcards.js';

const FALLBACK_WARNING_INTERVAL_MS = 60_000;

@Injectable()
export class RbacService {
  private readonly logger = new Logger(RbacService.name);
  private readonly ttlSeconds: number;
  private lastFallbackWarnAt = 0;

  /** Clock, replaceable in unit tests for rate-limit assertions. */
  now = () => Date.now();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(PERMISSION_CACHE) private readonly cache: PermissionCache,
    config: ConfigService,
  ) {
    const raw = config.get<number | string>('RBAC_CACHE_TTL');
    const parsed = Number(raw);
    this.ttlSeconds = Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_RBAC_CACHE_TTL;
  }

  async loadUserPermissionsFromDb(publicId: string): Promise<Set<string>> {
    const rows = await this.prisma.userRole.findMany({
      where: { user: { publicId, isActive: true }, role: { isActive: true } },
      select: {
        role: {
          select: {
            rolePermissions: { select: { permission: { select: { code: true } } } },
          },
        },
      },
    });
    const codes = new Set<string>();
    for (const row of rows) {
      for (const rp of row.role.rolePermissions) {
        codes.add(rp.permission.code);
      }
    }
    return codes;
  }

  /**
   * Loads effective permissions from cache first, falling back to PostgreSQL on miss or cache outage.
   * Never grants extra permissions on error. The stamp is taken before PostgreSQL is read, so a
   * revocation that lands meanwhile makes the stored entry unreachable instead of reviving old permissions.
   */
  async loadUserPermissions(publicId: string): Promise<Set<string>> {
    const stamp = await this.takeStamp(publicId);
    if (stamp !== null) {
      try {
        const cached = await this.cache.get(publicId, stamp);
        if (cached !== null) return cached;
      } catch (error) {
        this.warnFallback(error);
      }
    }
    return this.loadAndStore(publicId, stamp);
  }

  /**
   * Loads fresh permissions from PostgreSQL and stores them in cache (used on login).
   */
  async warmUserPermissions(publicId: string): Promise<Set<string>> {
    return this.loadAndStore(publicId, await this.takeStamp(publicId));
  }

  private async takeStamp(publicId: string): Promise<CacheStamp | null> {
    try {
      return await this.cache.stamp(publicId);
    } catch (error) {
      this.warnFallback(error);
      return null;
    }
  }

  private async loadAndStore(publicId: string, stamp: CacheStamp | null): Promise<Set<string>> {
    const fromDb = await this.loadUserPermissionsFromDb(publicId);
    if (stamp !== null) {
      try {
        await this.cache.set(publicId, stamp, fromDb, this.ttlSeconds);
      } catch (error) {
        this.warnFallback(error);
      }
    }
    return fromDb;
  }

  async invalidateUser(publicId: string): Promise<void> {
    try {
      await this.cache.invalidateUser(publicId);
    } catch (error) {
      this.warnFallback(error);
    }
  }

  async invalidateAll(): Promise<void> {
    try {
      await this.cache.invalidateAll();
    } catch (error) {
      this.warnFallback(error);
    }
  }

  /**
   * Resolves all active staff user IDs whose active roles grant `permission` (wildcards expanded,
   * PL-18 RT-03). Customers without roles are never returned. With `tx`, it reads on the caller's
   * transaction connection instead of taking another one from the pool.
   */
  async findUserIdsByPermission(permission: string, tx?: Tx): Promise<bigint[]> {
    const rows = await (tx ?? this.prisma).userRole.findMany({
      where: { user: { isActive: true }, role: { isActive: true } },
      select: {
        userId: true,
        role: {
          select: {
            rolePermissions: { select: { permission: { select: { code: true } } } },
          },
        },
      },
    });
    const matched = new Set<bigint>();
    for (const row of rows) {
      for (const rp of row.role.rolePermissions) {
        if (matchesPermission(rp.permission.code, permission)) {
          matched.add(row.userId);
          break;
        }
      }
    }
    return [...matched];
  }

  /**
   * Computes effective permissions at most once per GraphQL request and stores them on `ctx.permissions`.
   */
  async getPermissionsForContext(ctx: RbacContext, user: AuthUser): Promise<Set<string>> {
    if (ctx.permissions) return ctx.permissions;
    const loaded = await this.loadUserPermissions(user.publicId);
    ctx.permissions = loaded;
    return loaded;
  }

  private warnFallback(error: unknown): void {
    const current = this.now();
    if (this.lastFallbackWarnAt > 0 && current - this.lastFallbackWarnAt < FALLBACK_WARNING_INTERVAL_MS) {
      return;
    }
    this.lastFallbackWarnAt = current;
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Permission cache unavailable, falling back to PostgreSQL: ${message}`);
  }
}
