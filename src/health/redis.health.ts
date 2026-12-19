import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { PERMISSION_CACHE, type PermissionCache } from '../rbac/cache/permission-cache.interface.js';

@Injectable()
export class RedisHealthIndicator {
  private readonly logger = new Logger(RedisHealthIndicator.name);

  constructor(
    private readonly indicators: HealthIndicatorService,
    @Optional() @Inject(PERMISSION_CACHE) private readonly cache?: PermissionCache,
  ) {}

  isHealthy(key: string) {
    return this.indicators
      .check(key)
      .attempt(async () => {
        if (!this.cache) return { mode: 'memory' };
        try {
          return await this.cache.ping();
        } catch (error) {
          this.logger.error('Redis health check failed', { error: (error as Error).message });
          throw new Error('Redis unreachable');
        }
      })
      .withTimeout('1500ms');
  }
}
