import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../prisma/prisma.service.js';
import { RbacService } from '../rbac.service.js';
import { MemoryPermissionCache } from './memory-permission-cache.js';
import type { PermissionCache } from './permission-cache.interface.js';
import { EMPTY_PERMISSION_SENTINEL, RBAC_VERSION_KEY, RedisPermissionCache, type RedisLike } from './redis-permission-cache.js';

function fakeRedis(): RedisLike & { sets: Map<string, string[]>; strings: Map<string, string>; ttls: Map<string, number> } {
  const strings = new Map<string, string>();
  const sets = new Map<string, string[]>();
  const ttls = new Map<string, number>();
  return {
    strings,
    sets,
    ttls,
    async get(key) {
      return strings.get(key) ?? null;
    },
    async smembers(key) {
      return sets.get(key) ?? [];
    },
    async del(key) {
      const existed = sets.delete(key) || strings.delete(key);
      ttls.delete(key);
      return existed ? 1 : 0;
    },
    async incr(key) {
      // Match real Redis INCR semantics: missing key starts at 0, so first INCR returns 1.
      const next = Number(strings.get(key) ?? '0') + 1;
      strings.set(key, String(next));
      return next;
    },
    async ping() {
      return 'PONG';
    },
    pipeline() {
      const ops: Array<() => void> = [];
      return {
        del(key: string) {
          ops.push(() => {
            sets.delete(key);
            ttls.delete(key);
          });
        },
        sadd(key: string, ...members: string[]) {
          ops.push(() => {
            sets.set(key, [...new Set([...(sets.get(key) ?? []), ...members])]);
          });
        },
        expire(key: string, seconds: number) {
          ops.push(() => {
            ttls.set(key, seconds);
          });
        },
        async exec() {
          for (const op of ops) op();
          return [];
        },
      };
    },
  };
}

describe('MemoryPermissionCache', () => {
  it('stores, expires, invalidates a user, and invalidates all by bumping version', async () => {
    let time = 1_000;
    const cache = new MemoryPermissionCache(() => time);

    await cache.set('u1', ['catalog.*'], 10);
    await cache.set('u2', [], 10);
    expect(await cache.get('u1')).toEqual(new Set(['catalog.*']));
    expect(await cache.get('u2')).toEqual(new Set());

    await cache.invalidateUser('u1');
    expect(await cache.get('u1')).toBeNull();
    expect(await cache.get('u2')).toEqual(new Set());

    await cache.invalidateAll();
    expect(await cache.get('u2')).toBeNull();

    await cache.set('u3', ['*'], 5);
    time += 5_001;
    expect(await cache.get('u3')).toBeNull();
  });
});

describe('RedisPermissionCache', () => {
  it('uses rbac:v{version}:user:{publicId} SET keys with TTL and empty sentinel', async () => {
    const redis = fakeRedis();
    const cache = new RedisPermissionCache(redis);

    await cache.set('pub-1', ['catalog.product.read', 'pricing.*'], 600);
    expect(redis.sets.get('rbac:v0:user:pub-1')).toEqual(['catalog.product.read', 'pricing.*']);
    expect(redis.ttls.get('rbac:v0:user:pub-1')).toBe(600);
    expect(await cache.get('pub-1')).toEqual(new Set(['catalog.product.read', 'pricing.*']));

    // Empty set is stored with sentinel so it stays distinguishable from a cache miss.
    await cache.set('pub-empty', [], 600);
    expect(redis.sets.get('rbac:v0:user:pub-empty')).toEqual([EMPTY_PERMISSION_SENTINEL]);
    expect(await cache.get('pub-empty')).toEqual(new Set());

    await cache.invalidateUser('pub-1');
    expect(await cache.get('pub-1')).toBeNull();

    await cache.invalidateAll();
    expect(redis.strings.get(RBAC_VERSION_KEY)).toBe('1');
    expect(await cache.get('pub-empty')).toBeNull();
    expect(await cache.ping()).toEqual({ mode: 'redis' });
  });
});

describe('RbacService cache and Postgres fallback', () => {
  const config = { get: (k: string) => (k === 'RBAC_CACHE_TTL' ? 300 : undefined) } as unknown as ConfigService;

  it('serves cached permissions on hit and populates cache on miss', async () => {
    const cache = new MemoryPermissionCache();
    const findMany = vi.fn().mockResolvedValue([
      { role: { rolePermissions: [{ permission: { code: 'catalog.*' } }] } },
    ]);
    const prisma = { userRole: { findMany } } as unknown as PrismaService;
    const service = new RbacService(prisma, cache, config);

    expect(await service.loadUserPermissions('u1')).toEqual(new Set(['catalog.*']));
    expect(await service.loadUserPermissions('u1')).toEqual(new Set(['catalog.*']));
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('falls back to Postgres when cache fails and rate-limits warning logs to 1 per minute', async () => {
    let time = 100_000;
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const brokenCache: PermissionCache = {
      get: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      set: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      invalidateUser: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      invalidateAll: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      ping: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    };
    const findMany = vi.fn().mockResolvedValue([
      { role: { rolePermissions: [{ permission: { code: 'vehicles.carBrand.read' } }] } },
    ]);
    const prisma = { userRole: { findMany } } as unknown as PrismaService;
    const service = new RbacService(prisma, brokenCache, config);
    service.now = () => time;

    expect(await service.loadUserPermissions('u1')).toEqual(new Set(['vehicles.carBrand.read']));
    expect(await service.loadUserPermissions('u1')).toEqual(new Set(['vehicles.carBrand.read']));
    expect(warnSpy).toHaveBeenCalledTimes(1);

    time += 60_001;
    expect(await service.loadUserPermissions('u1')).toEqual(new Set(['vehicles.carBrand.read']));
    expect(warnSpy).toHaveBeenCalledTimes(2);
    warnSpy.mockRestore();
  });
});
