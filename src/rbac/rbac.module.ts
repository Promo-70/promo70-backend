import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RbacAuditService } from './rbac.audit.js';
import { RbacEngine } from './rbac.engine.js';
import { RbacGuard } from './rbac.guard.js';
import { RbacService } from './rbac.service.js';

@Global()
@Module({
  providers: [RbacService, RbacEngine, RbacAuditService, { provide: APP_GUARD, useClass: RbacGuard }],
  exports: [RbacService, RbacEngine, RbacAuditService],
})
export class RbacModule {}
