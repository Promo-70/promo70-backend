import { randomUUID } from 'node:crypto';
import { AuthenticationStorage, TokenService } from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { Redis } from 'ioredis';
import { resolveRedisUrl } from '../src/config/env.validation.js';
import { RedisRefreshTokenStore } from '../src/auth/redis-refresh-token.store.js';

const redisUrl = resolveRedisUrl(process.env as Record<string, unknown>);

describe.skipIf(!redisUrl)('RedisRefreshTokenStore contract & concurrency (e2e)', { timeout: 60_000 }, () => {
  const prefix = `auth:rt:test:${randomUUID().slice(0, 8)}:`;
  let redis: Redis;
  let store: RedisRefreshTokenStore;

  beforeAll(() => {
    redis = new Redis(redisUrl!, {
      connectTimeout: 3000,
      commandTimeout: 3000,
      maxRetriesPerRequest: 2,
    });
    store = new RedisRefreshTokenStore(redis, { prefix });
  });

  afterAll(async () => {
    const keys = await redis.keys(`${prefix}*`);
    if (keys.length > 0) {
      await redis.del(...keys);
    }
    await redis.quit();
  });

  const contractCases = authenticationStoreContract(
    async () => ({ refreshTokens: store }),
    { contracts: ['refreshTokens'], concurrent: true },
  );

  for (const testCase of contractCases) {
    it(testCase.name, testCase.run);
  }

  it('allows exactly 1 of 10 concurrent refreshes of the same token and revokes the family', async () => {
    const storage = new AuthenticationStorage({ contracts: [], allowInMemoryStorage: true });
    storage.registerSource({ refreshTokens: store });
    const tokens = new TokenService(storage, {
      accessToken: { key: 'a'.repeat(48), ttl: '15m' },
      refreshToken: { ttl: '30d', absoluteTtl: '90d' },
    });

    const userId = randomUUID();
    const initial = await tokens.issue(userId);

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => tokens.refresh(initial.refreshToken)),
    );

    const succeeded = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');

    expect(succeeded).toHaveLength(1);
    expect(failed).toHaveLength(9);

    // The winner's successor must be invalid because the concurrent reuse revoked the family.
    const winner = succeeded[0].value;
    await expect(tokens.refresh(winner.refreshToken)).rejects.toMatchObject({ reason: 'invalid' });

    // Every Redis key created for this test must have a finite TTL and never contain the raw token.
    const keys = await redis.keys(`${prefix}*`);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      expect(key).not.toContain(initial.refreshToken);
      expect(key).not.toContain(winner.refreshToken);
      const pttl = await redis.pttl(key);
      expect(pttl).toBeGreaterThan(0);
    }
  });
});
