import { CurrentUser } from '@nestjs/authentication';
import {
  Args,
  Context,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { t } from '@nestjs/i18n';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { ImportBatch } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import '../i18n/translations.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import type { ImportStatus, RowReason } from './imports.rules.js';
import { ImportsService } from './imports.service.js';
import {
  CreateImportBatchInput,
  ImportBatchFilter,
  ImportRowError,
  ImportTemplate,
  ImportUploadTicket,
} from './imports.types.js';
import type { Can } from './strategies/import-strategy.js';

const ID = { type: () => BigIntScalar };
const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Template imports (PL-19). Access rules live in `src/rbac/rules.ts` (imports.batch.*); creating a
 * batch also needs the permission of its type (imports.products.create, ...), checked in the service.
 */
@Resolver(() => ImportBatch)
export class ImportsResolver {
  constructor(
    private readonly imports: ImportsService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => [ImportBatch], { description: 'Newest first' })
  importBatches(
    @Args('filter', { type: () => ImportBatchFilter, nullable: true })
    filter?: ImportBatchFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.imports.list(toFilter(filter), skip, take);
  }

  @Query(() => Int)
  importBatchesCount(
    @Args('filter', { type: () => ImportBatchFilter, nullable: true })
    filter?: ImportBatchFilter,
  ) {
    return this.imports.count(toFilter(filter));
  }

  @Query(() => ImportBatch, { nullable: true })
  importBatch(@Args('id', ID) id: bigint) {
    return this.imports.findById(id);
  }

  @Query(() => ImportTemplate, {
    description: 'Columns and an example CSV of the import type (RF-05)',
  })
  importTemplate(
    @Args('importType', { type: () => String, nullable: true })
    importType?: string | null,
  ) {
    return this.imports.template(importType);
  }

  @Mutation(() => ImportUploadTicket, {
    description:
      'Step 1: a presigned PUT for one CSV of contentLength bytes (up to IMPORT_MAX_BYTES), valid 15 minutes',
  })
  requestImportUpload(
    @Args('contentLength', { type: () => Int, nullable: true })
    contentLength?: number | null,
  ) {
    return this.imports.requestUpload(contentLength);
  }

  @Mutation(() => ImportBatch, {
    description:
      'Step 2: validates every row without importing. REJECTED with errors by row and field, or READY with the simulation in summary',
  })
  async createImportBatch(
    @Args('input', { type: () => CreateImportBatchInput })
    input: CreateImportBatchInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    const actor = auditActor(user, ctx);
    return this.imports.create(input, actor, await this.can(user!, ctx));
  }

  @Mutation(() => ImportBatch, {
    description:
      'READY to IMPORTED in one transaction, after checking the rows again. The reason is required (RN-18). Audited. If a row no longer passes, nothing is written and the batch is REJECTED with the errors',
  })
  async approveImportBatch(
    @Args('id', ID) id: bigint,
    @Args('reason', { type: () => String, nullable: true })
    reason: string | null,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    const actor = auditActor(user, ctx);
    return this.imports.approve(id, reason, actor, await this.can(user!, ctx));
  }

  @Mutation(() => ImportBatch, {
    description: 'READY to REJECTED with a reason. Audited',
  })
  rejectImportBatch(
    @Args('id', ID) id: bigint,
    @Args('reason', { type: () => String, nullable: true })
    reason: string | null,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.imports.reject(id, reason, auditActor(user, ctx));
  }

  @ResolveField(() => [ImportRowError], {
    description: 'Problems of the file in file order, paginated',
  })
  errors(
    @Parent() batch: ImportBatch,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ): ImportRowError[] {
    return this.imports.errors(batch as never, skip, take).map((e) => ({
      ...e,
      message: t(`errors.imports.rowReason.${e.reason as RowReason}`),
    }));
  }

  private async can(user: AuthUser, ctx: GqlContext): Promise<Can> {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user,
    );
    return (permission) => hasAnyPermission(granted, [permission]);
  }
}

function toFilter(filter?: ImportBatchFilter) {
  return {
    importType: filter?.importType ?? null,
    status: (filter?.status as ImportStatus | null) ?? null,
  };
}
