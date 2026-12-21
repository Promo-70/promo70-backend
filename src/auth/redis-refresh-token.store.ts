import type { RefreshTokenRecord, RefreshTokenStore } from '@nestjs/authentication';
import type { Redis } from 'ioredis';

const DEFAULT_PREFIX = 'auth:rt:';
const DEFAULT_ABSOLUTE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const MIN_FALLBACK_TTL_MS = 60_000;

/**
 * Atomic compare-and-set: marks a refresh token as used only if the hash exists
 * and `usedAt` has not been set yet. Returns 1 if marked, 0 otherwise.
 */
const MARK_USED_LUA = `
if redis.call('EXISTS', KEYS[1]) == 0 then
  return 0
end
if redis.call('HEXISTS', KEYS[1], 'usedAt') == 1 then
  return 0
end
redis.call('HSET', KEYS[1], 'usedAt', ARGV[1])
return 1
`;

export interface RedisRefreshTokenStoreOptions {
  /** Key prefix in Redis (default: `auth:rt:`). */
  prefix?: string;
  /** Fallback TTL in ms when revoking a family whose expiry is not yet stored (default: 90d). */
  defaultAbsoluteTtlMs?: number;
}

/**
 * Redis-backed implementation of `@nestjs/authentication`'s `RefreshTokenStore`.
 *
 * Keys (all expire automatically, never storing raw tokens — `id` is already SHA-256):
 * - `{prefix}token:{id}`       HASH   familyId, userId, createdAt, expiresAt, familyExpiresAt, usedAt?, claims?
 * - `{prefix}revoked:{familyId}` STRING "1"
 * - `{prefix}user:{userId}`    SET    active familyIds for the user
 * - `{prefix}family:{familyId}` STRING familyExpiresAt (epoch ms) so revocation marks inherit the family TTL
 */
export class RedisRefreshTokenStore implements RefreshTokenStore {
  private readonly prefix: string;
  private readonly defaultAbsoluteTtlMs: number;

  constructor(
    private readonly redis: Redis,
    options: RedisRefreshTokenStoreOptions = {},
  ) {
    this.prefix = options.prefix ?? DEFAULT_PREFIX;
    this.defaultAbsoluteTtlMs = options.defaultAbsoluteTtlMs ?? DEFAULT_ABSOLUTE_TTL_MS;
  }

  private tokenKey(id: string): string {
    return `${this.prefix}token:${id}`;
  }

  private revokedKey(familyId: string): string {
    return `${this.prefix}revoked:${familyId}`;
  }

  private userKey(userId: string): string {
    return `${this.prefix}user:${userId}`;
  }

  private familyKey(familyId: string): string {
    return `${this.prefix}family:${familyId}`;
  }

  /**
   * Computes the Redis `PEXPIREAT` timestamp in epoch ms.
   * For real future dates, uses `familyExpiresAt` verbatim.
   * For simulated past timestamps (e.g. store contract tests with a fixed clock),
   * keeps a finite TTL relative to wall-clock `Date.now()` so Redis does not immediately evict the key.
   */
  private effectiveExpireAtMs(familyExpiresAtMs: number, createdAtMs?: number): number {
    const now = Date.now();
    if (familyExpiresAtMs > now) {
      return familyExpiresAtMs;
    }
    const span =
      createdAtMs !== undefined
        ? Math.max(familyExpiresAtMs - createdAtMs, MIN_FALLBACK_TTL_MS)
        : this.defaultAbsoluteTtlMs;
    return now + span;
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    const tokenKey = this.tokenKey(record.id);
    const userKey = this.userKey(record.userId);
    const familyKey = this.familyKey(record.familyId);
    const familyExpiresAtMs = record.familyExpiresAt.getTime();
    const expireAtMs = this.effectiveExpireAtMs(familyExpiresAtMs, record.createdAt.getTime());

    const fields: Record<string, string> = {
      familyId: record.familyId,
      userId: record.userId,
      createdAt: String(record.createdAt.getTime()),
      expiresAt: String(record.expiresAt.getTime()),
      familyExpiresAt: String(familyExpiresAtMs),
    };
    if (record.usedAt !== undefined) {
      fields.usedAt = String(record.usedAt.getTime());
    }
    if (record.claims !== undefined) {
      fields.claims = JSON.stringify(record.claims);
    }

    const currentUserPttl = await this.redis.pttl(userKey);
    const userExpireAtMs =
      currentUserPttl > 0 ? Math.max(Date.now() + currentUserPttl, expireAtMs) : expireAtMs;

    const multi = this.redis.multi();
    multi.hset(tokenKey, fields);
    multi.pexpireat(tokenKey, expireAtMs);
    multi.set(familyKey, String(familyExpiresAtMs));
    multi.pexpireat(familyKey, expireAtMs);
    multi.sadd(userKey, record.familyId);
    multi.pexpireat(userKey, userExpireAtMs);
    const results = await multi.exec();
    assertExecSucceeded(results);
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const data = await this.redis.hgetall(this.tokenKey(id));
    if (!data || !data.familyId || !data.userId) {
      return undefined;
    }

    const record: RefreshTokenRecord = {
      id,
      familyId: data.familyId,
      userId: data.userId,
      createdAt: new Date(Number(data.createdAt)),
      expiresAt: new Date(Number(data.expiresAt)),
      familyExpiresAt: new Date(Number(data.familyExpiresAt)),
    };

    if (data.usedAt !== undefined && data.usedAt !== '') {
      record.usedAt = new Date(Number(data.usedAt));
    }
    if (data.claims !== undefined && data.claims !== '') {
      record.claims = JSON.parse(data.claims) as Record<string, unknown>;
    }

    return record;
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    const result = await this.redis.eval(
      MARK_USED_LUA,
      1,
      this.tokenKey(id),
      String(at.getTime()),
    );
    return Number(result) === 1;
  }

  async isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    const exists = await this.redis.exists(this.revokedKey(familyId));
    return exists === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    const storedFamilyExpiry = await this.redis.get(this.familyKey(familyId));
    const expireAtMs = storedFamilyExpiry
      ? this.effectiveExpireAtMs(Number(storedFamilyExpiry))
      : Date.now() + this.defaultAbsoluteTtlMs;

    const revokedKey = this.revokedKey(familyId);
    const pipeline = this.redis.pipeline();
    pipeline.set(revokedKey, '1');
    pipeline.pexpireat(revokedKey, expireAtMs);
    const results = await pipeline.exec();
    assertExecSucceeded(results);
  }

  async revokeUserRefreshTokens(userId: string): Promise<void> {
    const userKey = this.userKey(userId);
    const familyIds = await this.redis.smembers(userKey);
    if (familyIds.length === 0) {
      return;
    }

    const familyExpiries = await this.redis.mget(...familyIds.map((fid) => this.familyKey(fid)));
    const pipeline = this.redis.pipeline();
    for (let i = 0; i < familyIds.length; i++) {
      const familyId = familyIds[i];
      const storedExpiry = familyExpiries[i];
      const expireAtMs = storedExpiry
        ? this.effectiveExpireAtMs(Number(storedExpiry))
        : Date.now() + this.defaultAbsoluteTtlMs;
      const revokedKey = this.revokedKey(familyId);
      pipeline.set(revokedKey, '1');
      pipeline.pexpireat(revokedKey, expireAtMs);
    }
    pipeline.srem(userKey, ...familyIds);
    const results = await pipeline.exec();
    assertExecSucceeded(results);
  }
}

function assertExecSucceeded(results: Array<[Error | null, unknown]> | null): void {
  if (!results) {
    throw new Error('Redis transaction aborted');
  }
  for (const [error] of results) {
    if (error) {
      throw error;
    }
  }
}
