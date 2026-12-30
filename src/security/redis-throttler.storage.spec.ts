import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';

describe('RedisThrottlerStorage', () => {
  it('counts in Redis, under one key per throttler and tracker', async () => {
    const evalMock = vi.fn(async () => [3, 45_200, 0, 0]);
    const storage = new RedisThrottlerStorage({ eval: evalMock } as unknown as Redis);

    await expect(storage.increment('default:user:abc', 60_000, 10, 60_000, 'default')).resolves.toEqual({
      totalHits: 3,
      timeToExpire: 46,
      isBlocked: false,
      timeToBlockExpire: 0,
    });
    expect(evalMock).toHaveBeenCalledWith(
      expect.any(String),
      2,
      'ratelimit:default:default:user:abc:hits',
      'ratelimit:default:default:user:abc:block',
      '60000',
      '10',
      '60000',
    );
  });

  it('reports a blocked key with the seconds left', async () => {
    const storage = new RedisThrottlerStorage({
      eval: vi.fn(async () => [11, 30_000, 1, 59_500]),
    } as unknown as Redis);
    await expect(storage.increment('k', 60_000, 10, 60_000, 'auth')).resolves.toMatchObject({
      isBlocked: true,
      timeToBlockExpire: 60,
    });
  });

  it('falls back to memory without Redis and while Redis fails', async () => {
    for (const redis of [
      null,
      { eval: vi.fn(async () => Promise.reject(new Error('down'))) } as unknown as Redis,
    ]) {
      const storage = new RedisThrottlerStorage(redis);
      const first = await storage.increment('k', 60_000, 1, 60_000, 'default');
      const second = await storage.increment('k', 60_000, 1, 60_000, 'default');
      expect(first.isBlocked).toBe(false);
      expect(second.isBlocked).toBe(true);
    }
  });
});
