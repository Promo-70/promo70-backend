import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { PermissionCache } from './permission-cache.interface.js';

export const RBAC_VERSION_KEY = 'rbac:version';
export const EMPTY_PERMISSION_SENTINEL = '__RBAC_EMPTY__';

export interface RedisLike {
  get(key: string): Promise<string | null>;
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
 * under `rbac:v{version}:user:{publicId}` with TTL `RBAC_CACHE_TTL`.
 */
export class RedisPermissionCache implements PermissionCache, OnModuleDestroy {
  private readonly logger = new Logger(RedisPermissionCache.name);
  private readonly client: RedisLike;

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
    } else {
      this.client = redisUrlOrClient;
    }
  }

  private async getVersion(): Promise<string> {
    const value = await this.client.get(RBAC_VERSION_KEY);
    // Default to '0' so the very first Redis INCR (which sets a missing key to 1) invalidates all v0 keys.
    return value ?? '0';
  }

  private async userKey(publicId: string): Promise<string> {
    const version = await this.getVersion();
    return `rbac:v${version}:user:${publicId}`;
  }

  async get(userKey: string): Promise<Set<string> | null> {
    const key = await this.userKey(userKey);
    const members = await this.client.smembers(key);
    if (members.length === 0) return null;
    const set = new Set<string>();
    for (const member of members) {
      if (member !== EMPTY_PERMISSION_SENTINEL) set.add(member);
    }
    return set;
  }

  async set(userKey: string, codes: Iterable<string>, ttlSeconds: number): Promise<void> {
    const key = await this.userKey(userKey);
    const values = [...codes];
    const members = values.length > 0 ? values : [EMPTY_PERMISSION_SENTINEL];
    const pipeline = this.client.pipeline();
    pipeline.del(key);
    pipeline.sadd(key, ...members);
    pipeline.expire(key, ttlSeconds);
    await pipeline.exec();
  }

  async invalidateUser(publicId: string): Promise<void> {
    const key = await this.userKey(publicId);
    await this.client.del(key);
  }

  async invalidateAll(): Promise<void> {
    await this.client.incr(RBAC_VERSION_KEY);
  }

  async ping(): Promise<{ mode: 'redis' | 'memory' }> {
    const pong = await this.client.ping();
    if (pong !== 'PONG') throw new Error('Redis ping failed');
    return { mode: 'redis' };
  }

  async onModuleDestroy(): Promise<void> {
    try {
      await this.client.quit?.();
    } catch {
      this.client.disconnect?.();
    }
  }
}
