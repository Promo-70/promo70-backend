import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import { RedisThrottlerStorage } from './redis-throttler.storage.js';
import {
  AUTH_RATE_LIMITED_COORDINATES,
  coordinateOf,
  GqlThrottlerGuard,
  ipTracker,
  userOrIpTracker,
} from './gql-throttler.guard.js';
import { rateLimitSettings } from './security.config.js';
import { RATE_LIMIT_SETTINGS } from './security.tokens.js';

/**
 * Rate limiting (`@nestjs/throttler`, counters in Redis). Two windows run on every call:
 * - `default`: RATE_LIMIT_MAX calls per RATE_LIMIT_TTL for each user (or address when anonymous);
 * - `auth`: RATE_LIMIT_AUTH_MAX sign-in, sign-up and recovery calls per RATE_LIMIT_TTL per address,
 *   on top of the per-account lock after failed passwords (PL-14).
 * Imported after AuthModule and RbacModule: global guards run in module order, so `req.user`
 * is set when this guard counts.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService, REDIS_CLIENT],
      useFactory: (config: ConfigService, redis: Redis | null) => {
        const settings = rateLimitSettings(configSnapshot(config));
        return {
          storage: new RedisThrottlerStorage(redis),
          // Key per tracker and window, not per resolver: the limit covers the whole API.
          generateKey: (_context, tracker, name) => `${name}:${tracker}`,
          throttlers: [
            {
              name: 'default',
              ttl: settings.ttlMs,
              limit: settings.max,
              getTracker: (req) => userOrIpTracker(req),
            },
            {
              name: 'auth',
              ttl: settings.ttlMs,
              limit: settings.authMax,
              getTracker: (req) => ipTracker(req),
              skipIf: (context) => {
                const coordinate = coordinateOf(context);
                return !coordinate || !AUTH_RATE_LIMITED_COORDINATES.has(coordinate);
              },
            },
          ],
        };
      },
    }),
  ],
  providers: [
    {
      provide: RATE_LIMIT_SETTINGS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => rateLimitSettings(configSnapshot(config)),
    },
    { provide: APP_GUARD, useClass: GqlThrottlerGuard },
  ],
})
export class SecurityModule {}

function configSnapshot(config: ConfigService): Record<string, unknown> {
  return {
    NODE_ENV: config.get('NODE_ENV'),
    RATE_LIMIT_ENABLED: config.get('RATE_LIMIT_ENABLED'),
    RATE_LIMIT_TTL: config.get('RATE_LIMIT_TTL'),
    RATE_LIMIT_MAX: config.get('RATE_LIMIT_MAX'),
    RATE_LIMIT_AUTH_MAX: config.get('RATE_LIMIT_AUTH_MAX'),
  };
}
