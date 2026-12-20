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
    async mget(...keys) {
      return keys.map((key) => strings.get(key) ?? null);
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
    const put = async (id: string, codes: string[], ttl: number) => cache.set(id, await cache.stamp(id), codes, ttl);
    const read = async (id: string) => cache.get(id, await cache.stamp(id));

    await put('u1', ['catalog.*'], 10);
    await put('u2', [], 10);
    expect(await read('u1')).toEqual(new Set(['catalog.*']));
    expect(await read('u2')).toEqual(new Set());

    await cache.invalidateUser('u1');
    expect(await read('u1')).toBeNull();
    expect(await read('u2')).toEqual(new Set());

    await cache.invalidateAll();
    expect(await read('u2')).toBeNull();

    await put('u3', ['*'], 5);
    time += 5_001;
    expect(await read('u3')).toBeNull();
  });

  it('never revives permissions loaded before an invalidation', async () => {
    const cache = new MemoryPermissionCache();
    const stale = await cache.stamp('u1');
    await cache.invalidateUser('u1'); // revokeRole lands while the old set is being read from PostgreSQL
    await cache.set('u1', stale, ['sales.*'], 600);
    expect(await cache.get('u1', await cache.stamp('u1'))).toBeNull();
  });
});

describe('RedisPermissionCache', () => {
  it('uses rbac:v{version}:g{generation}:user:{publicId} SET keys with TTL and empty sentinel', async () => {
    const redis = fakeRedis();
    const cache = new RedisPermissionCache(redis);
    const put = async (id: string, codes: string[]) => cache.set(id, await cache.stamp(id), codes, 600);
    const read = async (id: string) => cache.get(id, await cache.stamp(id));

    await put('pub-1', ['catalog.product.read', 'pricing.*']);
    expect(redis.sets.get('rbac:v0:g0:user:pub-1')).toEqual(['catalog.product.read', 'pricing.*']);
    expect(redis.ttls.get('rbac:v0:g0:user:pub-1')).toBe(600);
    expect(await read('pub-1')).toEqual(new Set(['catalog.product.read', 'pricing.*']));

    // Empty set is stored with sentinel so it stays distinguishable from a cache miss.
    await put('pub-empty', []);
    expect(redis.sets.get('rbac:v0:g0:user:pub-empty')).toEqual([EMPTY_PERMISSION_SENTINEL]);
    expect(await read('pub-empty')).toEqual(new Set());

    await cache.invalidateUser('pub-1');
    expect(await read('pub-1')).toBeNull();
    expect(await read('pub-empty')).toEqual(new Set());

    await cache.invalidateAll();
    expect(redis.strings.get(RBAC_VERSION_KEY)).toBe('1');
    expect(await read('pub-empty')).toBeNull();
    expect(await cache.ping()).toEqual({ mode: 'redis' });
  });

  it('a set made with a stamp taken before an invalidation is never read', async () => {
    const cache = new RedisPermissionCache(fakeRedis());
    for (const invalidate of [() => cache.invalidateUser('pub-1'), () => cache.invalidateAll()]) {
      const stale = await cache.stamp('pub-1');
      await invalidate();
      await cache.set('pub-1', stale, ['sales.*'], 600);
      expect(await cache.get('pub-1', await cache.stamp('pub-1'))).toBeNull();
    }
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

  it('does not cache permissions read before a revocation that lands meanwhile', async () => {
    const cache = new MemoryPermissionCache();
    let release!: () => void;
    const findMany = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = () => resolve([{ role: { rolePermissions: [{ permission: { code: 'sales.*' } }] } }]);
          }),
      )
      .mockResolvedValue([]);
    const prisma = { userRole: { findMany } } as unknown as PrismaService;
    const service = new RbacService(prisma, cache, config);

    const pending = service.loadUserPermissions('u1');
    await vi.waitFor(() => expect(findMany).toHaveBeenCalledTimes(1));
    await service.invalidateUser('u1'); // revokeRole commits while the first load is in flight
    release();
    expect(await pending).toEqual(new Set(['sales.*']));
    expect(await service.loadUserPermissions('u1')).toEqual(new Set());
  });

  it('falls back to Postgres when cache fails and rate-limits warning logs to 1 per minute', async () => {
    let time = 100_000;
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const brokenCache: PermissionCache = {
      stamp: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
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
