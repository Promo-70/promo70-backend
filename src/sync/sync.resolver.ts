import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { SyncQueueLog } from '../graphql/generated/models.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import { SyncService, type SyncCaller } from './sync.service.js';
import {
  ResolveSyncOperationInput,
  SyncBatchInput,
  SyncOperationResult,
  SyncOperationsFilterInput,
} from './sync.types.js';

type GqlContext = Parameters<typeof auditActor>[1];

@Resolver(() => SyncQueueLog)
export class SyncResolver {
  constructor(
    private readonly sync: SyncService,
    private readonly rbac: RbacService,
  ) {}

  @Mutation(() => [SyncOperationResult], {
    description:
      'Receives a batch of offline operations with client publicId idempotency and conflict detection (PL-01). Each operation also needs the permission of its online mutation (RECEIPT: inventory.receipt.create); refused operations come back as REJECTED with their error',
  })
  async syncOperations(
    @Args('input') input: SyncBatchInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ): Promise<SyncOperationResult[]> {
    return this.sync.syncBatch(input, await this.caller(user, ctx));
  }

  @Query(() => [SyncQueueLog], {
    name: 'syncOperations',
    description:
      'Lists offline sync queue operations; callers without sync.operation.review only see their own (PL-01)',
  })
  async listSyncOperations(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('filter', { nullable: true }) filter?: SyncOperationsFilterInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.sync.list(filter, await this.caller(user, ctx), skip, take);
  }

  @Query(() => SyncQueueLog, {
    description: 'Returns a single sync operation by its publicId (PL-01)',
  })
  async syncOperation(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.sync.findOne(publicId, await this.caller(user, ctx));
  }

  @Mutation(() => SyncQueueLog, {
    description:
      'Resolves a CONFLICT_DETECTED operation with ACCEPT, CORRECT, or DISCARD and mandatory audit reason (PL-01). ACCEPT and CORRECT also need the permission of the operation itself',
  })
  async resolveSyncOperation(
    @Args('input') input: ResolveSyncOperationInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.sync.resolve(input, await this.caller(user, ctx));
  }

  private async caller(user: AuthUser, ctx: GqlContext): Promise<SyncCaller> {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user,
    );
    return {
      actor: auditActor(user, ctx),
      can: (permission) => hasAnyPermission(granted, [permission]),
    };
  }
}
