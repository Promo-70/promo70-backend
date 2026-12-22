import { Global, Module } from '@nestjs/common';
import { AUDIT_RECORDER } from '../common/audit.js';
import { AuditResolver } from './audit.resolver.js';
import { AuditService } from './audit.service.js';

/**
 * Global append-only audit module (PL-03).
 * Exports `AuditService` and backs the shared `AUDIT_RECORDER` token so every module
 * writes through the same normalized, secret-scrubbed implementation.
 */
@Global()
@Module({
  providers: [
    AuditService,
    AuditResolver,
    { provide: AUDIT_RECORDER, useExisting: AuditService },
  ],
  exports: [AuditService, AUDIT_RECORDER],
})
export class AuditModule {}
