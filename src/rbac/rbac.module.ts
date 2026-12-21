import { Global, Logger, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module.js';
import { MemoryPermissionCache } from './cache/memory-permission-cache.js';
import { PERMISSION_CACHE } from './cache/permission-cache.interface.js';
import { RedisPermissionCache, type RedisLike } from './cache/redis-permission-cache.js';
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
      inject: [REDIS_CLIENT],
      useFactory: (redis: Redis | null) => {
        const logger = new Logger('PermissionCache');
        if (redis) {
          logger.log('Using RedisPermissionCache');
          return new RedisPermissionCache(redis as unknown as RedisLike);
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
