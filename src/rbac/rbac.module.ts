import { Global, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { resolveRedisUrl } from '../config/env.validation.js';
import { MemoryPermissionCache } from './cache/memory-permission-cache.js';
import { PERMISSION_CACHE } from './cache/permission-cache.interface.js';
import { RedisPermissionCache } from './cache/redis-permission-cache.js';
import { RbacAdminService } from './rbac-admin.service.js';
import { RbacAuditService } from './rbac.audit.js';
import { RbacEngine } from './rbac.engine.js';
import { RbacGuard } from './rbac.guard.js';
import { RbacResolver } from './rbac.resolver.js';
import { RbacService } from './rbac.service.js';

@Global()
@Module({
  providers: [
    {
      provide: PERMISSION_CACHE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const logger = new Logger('PermissionCache');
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

        if (redisUrl) {
          logger.log('Using RedisPermissionCache');
          return new RedisPermissionCache(redisUrl);
        }

        logger.log('Using MemoryPermissionCache (REDIS_URL not configured)');
        return new MemoryPermissionCache();
      },
    },
    RbacService,
    RbacAdminService,
    RbacEngine,
    RbacAuditService,
    RbacResolver,
    { provide: APP_GUARD, useClass: RbacGuard },
  ],
  exports: [PERMISSION_CACHE, RbacService, RbacAdminService, RbacEngine, RbacAuditService],
})
export class RbacModule {}
