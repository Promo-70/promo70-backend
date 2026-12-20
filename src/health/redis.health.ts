import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { PERMISSION_CACHE, type PermissionCache } from '../rbac/cache/permission-cache.interface.js';

const PING_TIMEOUT_MS = 1500;

/**
 * Reports the RBAC permission cache on `GET /ready` without ever failing readiness: Redis is only a
 * cache, and RbacService falls back to PostgreSQL when it is down. Failing here would take every
 * instance out of the load balancer during a Redis outage although they can still serve.
 */
@Injectable()
export class RedisHealthIndicator {
  private readonly logger = new Logger(RedisHealthIndicator.name);

  constructor(
    private readonly indicators: HealthIndicatorService,
    @Optional() @Inject(PERMISSION_CACHE) private readonly cache?: PermissionCache,
  ) {}

  async isHealthy(key: string) {
    const indicator = this.indicators.check(key);
    if (!this.cache) return indicator.up({ mode: 'memory' });
    try {
      return indicator.up(await withTimeout(this.cache.ping(), PING_TIMEOUT_MS));
    } catch (error) {
      this.logger.error('Redis health check failed, serving permissions from PostgreSQL', {
        error: (error as Error).message,
      });
      // No connection details in the answer.
      return indicator.up({ mode: 'redis', degraded: true });
    }
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Redis ping timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
