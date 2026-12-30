import { Logger, type OnApplicationShutdown } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { CacheStamp, PermissionCache } from './permission-cache.interface.js';

export const RBAC_VERSION_KEY = 'rbac:version';
/** Per-user generation, bumped by invalidateUser. */
export const rbacUserGenerationKey = (publicId: string) => `rbac:gen:user:${publicId}`;
export const EMPTY_PERMISSION_SENTINEL = '__RBAC_EMPTY__';

export interface RedisLike {
  get(key: string): Promise<string | null>;
  mget(...keys: string[]): Promise<Array<string | null>>;
  smembers(key: string): Promise<string[]>;
  del(key: string): Promise<number>;
  incr(key: string): Promise<number>;
  ping(): Promise<string>;
  pipeline(): {
    del(key: string): unknown;
    sadd(key: string, ...members: string[]): unknown;
    expire(key: string, seconds: number): unknown;
    exec(): Promise<unknown>;
  };
  quit?(): Promise<unknown>;
  disconnect?(): void;
  on?(event: string, listener: (...args: unknown[]) => void): unknown;
}

/**
 * Redis-backed `PermissionCache` storing each user's effective permission codes as a Redis SET
 * under `rbac:v{version}:g{generation}:user:{publicId}` with TTL `RBAC_CACHE_TTL`.
 */
export class RedisPermissionCache implements PermissionCache, OnApplicationShutdown {
  private readonly logger = new Logger(RedisPermissionCache.name);
  private readonly client: RedisLike;
  private readonly ownsClient: boolean;

  constructor(redisUrlOrClient: string | RedisLike) {
    if (typeof redisUrlOrClient === 'string') {
      const client = new Redis(redisUrlOrClient, {
        connectTimeout: 1500,
        commandTimeout: 1000,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      client.on('error', (error: Error) => {
        // Handled cleanly so Redis outages never crash the Node process with unhandled error events.
        this.logger.debug(`Redis client error: ${error.message}`);
      });
      this.client = client as unknown as RedisLike;
      this.ownsClient = true;
    } else {
      this.client = redisUrlOrClient;
      this.ownsClient = false;
    }
  }

  async stamp(publicId: string): Promise<CacheStamp> {
    const [version, generation] = await this.client.mget(RBAC_VERSION_KEY, rbacUserGenerationKey(publicId));
    // Missing keys read as 0, so the very first INCR (which sets a missing key to 1) invalidates the v0 entries.
    return `${version ?? '0'}:${generation ?? '0'}`;
  }

  /** `rbac:v{version}:g{generation}:user:{publicId}`: an invalidation moves readers to a new key. */
  private userKey(publicId: string, stamp: CacheStamp): string {
    const [version, generation] = stamp.split(':');
    return `rbac:v${version}:g${generation}:user:${publicId}`;
  }

  async get(publicId: string, stamp: CacheStamp): Promise<Set<string> | null> {
    const members = await this.client.smembers(this.userKey(publicId, stamp));
    if (members.length === 0) return null;
    const set = new Set<string>();
    for (const member of members) {
      if (member !== EMPTY_PERMISSION_SENTINEL) set.add(member);
    }
    return set;
  }

  /** Writes under the stamp's key: after an invalidation that key is no longer read and expires with its TTL. */
  async set(publicId: string, stamp: CacheStamp, codes: Iterable<string>, ttlSeconds: number): Promise<void> {
    const key = this.userKey(publicId, stamp);
    const values = [...codes];
    const members = values.length > 0 ? values : [EMPTY_PERMISSION_SENTINEL];
    const pipeline = this.client.pipeline();
    pipeline.del(key);
    pipeline.sadd(key, ...members);
    pipeline.expire(key, ttlSeconds);
    await pipeline.exec();
  }

  async invalidateUser(publicId: string): Promise<void> {
    await this.client.incr(rbacUserGenerationKey(publicId));
  }

  async invalidateAll(): Promise<void> {
    await this.client.incr(RBAC_VERSION_KEY);
  }

  async ping(): Promise<{ mode: 'redis' | 'memory' }> {
    const pong = await this.client.ping();
    if (pong !== 'PONG') throw new Error('Redis ping failed');
    return { mode: 'redis' };
  }

  /** Closes after the HTTP server, so requests still in flight during the drain keep their cache. */
  async onApplicationShutdown(): Promise<void> {
    if (!this.ownsClient) return;
    try {
      await this.client.quit?.();
    } catch {
      this.client.disconnect?.();
    }
  }
}
