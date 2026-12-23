import { Args, Int, Query, Resolver } from '@nestjs/graphql';
import { AuditLog } from '../graphql/generated/models.js';
import { AuditService } from './audit.service.js';
import { AuditLogFilter } from './audit.types.js';

/**
 * Read-only GraphQL API for immutable audit logs (PL-03 RT-06).
 * Protected by `audit.log.read` in `src/rbac/rules.ts`.
 * No mutations are exposed: rows can only be inserted via `AuditService.record()`.
 */
@Resolver(() => AuditLog)
export class AuditResolver {
  constructor(private readonly audit: AuditService) {}

  @Query(() => [AuditLog], {
    name: 'auditLogs',
    description:
      'Queries immutable audit log entries within a mandatory date range (max 31 days), ordered newest first.',
  })
  auditLogs(
    @Args('filter', { type: () => AuditLogFilter }) filter: AuditLogFilter,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', {
      type: () => Int,
      nullable: true,
      description: 'Default 50, maximum 500',
    })
    take?: number | null,
  ) {
    return this.audit.findMany(filter, skip, take);
  }

  @Query(() => Int, {
    name: 'auditLogsCount',
    description:
      'Counts audit log entries matching the given filter (max 31-day date range).',
  })
  auditLogsCount(
    @Args('filter', { type: () => AuditLogFilter }) filter: AuditLogFilter,
  ) {
    return this.audit.count(filter);
  }
}
