import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { resolveRedisUrl } from '../config/env.validation.js';

export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

/**
 * Shared Redis connection used by RBAC permission cache and auth refresh-token storage.
 * Resolves to `null` in non-production environments when `REDIS_URL` / `REDIS_HOST` is not set.
 */
@Global()
@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Redis | null => {
        const logger = new Logger('RedisModule');
        const redisUrl = resolveRedisUrl({
          REDIS_URL: config.get<string>('REDIS_URL'),
          REDIS_HOST: config.get<string>('REDIS_HOST'),
          REDIS_PORT: config.get<string>('REDIS_PORT'),
          REDIS_USERNAME: config.get<string>('REDIS_USERNAME'),
          REDIS_PASSWORD: config.get<string>('REDIS_PASSWORD'),
        });

        if (config.get<string>('NODE_ENV') === 'production' && !redisUrl) {
          throw new Error('REDIS_URL is required when NODE_ENV=production.');
        }

        if (!redisUrl) {
          return null;
        }

        const client = new Redis(redisUrl, {
          connectTimeout: 1500,
          commandTimeout: 1000,
          maxRetriesPerRequest: 1,
          enableOfflineQueue: false,
        });
        client.on('error', (error: Error) => {
          // Handled so Redis outages never crash the Node process with unhandled error events.
          logger.debug(`Redis client error: ${error.message}`);
        });
        return client;
      },
    },
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly client: Redis | null) {}

  /** Closes after the HTTP server (see PrismaService.onApplicationShutdown): in-flight requests keep Redis. */
  async onApplicationShutdown(): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
