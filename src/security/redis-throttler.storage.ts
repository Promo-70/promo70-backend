import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { type ThrottlerStorage, ThrottlerStorageService } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module.js';

/**
 * Fixed window with a block: the first hit starts the window (PEXPIRE ttl); the hit that goes over
 * the limit blocks the key for `block` ms. Atomic, so every instance shares one count.
 * Returns {totalHits, windowTtlMs, blocked (0|1), blockTtlMs}.
 */
const INCREMENT_SCRIPT = `
local hitsKey = KEYS[1]
local blockKey = KEYS[2]
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local block = tonumber(ARGV[3])
local blockTtl = redis.call('PTTL', blockKey)
if blockTtl > 0 then
  local hits = tonumber(redis.call('GET', hitsKey) or '0')
  return {hits, math.max(redis.call('PTTL', hitsKey), 0), 1, blockTtl}
end
local hits = redis.call('INCR', hitsKey)
local windowTtl = redis.call('PTTL', hitsKey)
if hits == 1 or windowTtl < 0 then
  redis.call('PEXPIRE', hitsKey, ttl)
  windowTtl = ttl
end
if hits > limit then
  redis.call('SET', blockKey, '1', 'PX', block)
  return {hits, windowTtl, 1, block}
end
return {hits, windowTtl, 0, 0}
`;

type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage['increment']>>;

const KEY_PREFIX = 'ratelimit';
/** Log a Redis failure at most once a minute: under an outage every request would log it. */
const FAILURE_LOG_INTERVAL_MS = 60_000;

/**
 * Rate-limit counters in Redis, shared by every API instance. Without Redis (local development) or
 * while Redis fails, counts fall back to this instance's memory: the limit still applies per
 * instance and a Redis outage never blocks the API.
 */
@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly memory = new ThrottlerStorageService();
  private lastFailureLog = 0;

  constructor(@Optional() @Inject(REDIS_CLIENT) private readonly redis?: Redis | null) {}

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    if (!this.redis) {
      return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
    }
    const base = `${KEY_PREFIX}:${throttlerName}:${key}`;
    try {
      const [hits, windowTtl, blocked, blockTtl] = (await this.redis.eval(
        INCREMENT_SCRIPT,
        2,
        `${base}:hits`,
        `${base}:block`,
        String(ttl),
        String(limit),
        String(blockDuration),
      )) as [number, number, number, number];
      return {
        totalHits: Number(hits),
        timeToExpire: Math.ceil(Number(windowTtl) / 1000),
        isBlocked: Number(blocked) === 1,
        timeToBlockExpire: Math.ceil(Number(blockTtl) / 1000),
      };
    } catch (error) {
      const now = Date.now();
      if (now - this.lastFailureLog >= FAILURE_LOG_INTERVAL_MS) {
        this.lastFailureLog = now;
        this.logger.warn(
          `Rate limit counters fell back to memory: Redis failed (${error instanceof Error ? error.message : String(error)})`,
        );
      }
      return this.memory.increment(key, ttl, limit, blockDuration, throttlerName);
    }
  }

  onApplicationShutdown(): void {
    this.memory.onApplicationShutdown?.();
  }
}
