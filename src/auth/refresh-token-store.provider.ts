import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthenticationStorage } from '@nestjs/authentication';
import type { Redis } from 'ioredis';
import {
  DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL,
  parseDurationMs,
} from '../config/env.validation.js';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import { RedisRefreshTokenStore } from './redis-refresh-token.store.js';

/**
 * Registers `RedisRefreshTokenStore` into `@nestjs/authentication`'s `AuthenticationStorage`
 * before `onModuleInit` locks the storage registry.
 *
 * - With `REDIS_URL`: stores refresh tokens in Redis (`auth:rt:*`).
 * - Without `REDIS_URL` in development/test: logs a warning and keeps the package's in-memory store.
 * - Without `REDIS_URL` in production: throws at startup.
 */
@Injectable()
export class RefreshTokenStoreRegistrar {
  private readonly logger = new Logger(RefreshTokenStoreRegistrar.name);
  readonly store?: RedisRefreshTokenStore;

  constructor(
    storage: AuthenticationStorage,
    config: ConfigService,
    @Optional() @Inject(REDIS_CLIENT) redis: Redis | null,
  ) {
    if (redis) {
      const absoluteTtl =
        config.get<string | number>('AUTH_REFRESH_TOKEN_ABSOLUTE_TTL') ??
        DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL;
      const defaultAbsoluteTtlMs = parseDurationMs(
        absoluteTtl,
        'AUTH_REFRESH_TOKEN_ABSOLUTE_TTL',
      );
      this.store = new RedisRefreshTokenStore(redis, { defaultAbsoluteTtlMs });
      storage.registerSource({ refreshTokens: this.store });
      this.logger.log('Registered RedisRefreshTokenStore for refresh tokens');
      return;
    }

    if (config.get<string>('NODE_ENV') === 'production') {
      throw new Error('REDIS_URL is required when NODE_ENV=production.');
    }

    this.logger.warn(
      'REDIS_URL is not configured: using in-memory refresh token store (development only)',
    );
  }
}
