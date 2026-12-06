// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { SyncQueueLogCreateInput, SyncQueueLogUpdateInput, SyncQueueLogWhereInput } from '../inputs.js';
import { SyncQueueLog, User } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => SyncQueueLog)
export class SyncQueueLogResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [SyncQueueLog], { name: "syncQueueLogs" })
  syncQueueLogs(
    @Args('where', { type: () => SyncQueueLogWhereInput, nullable: true }) where?: SyncQueueLogWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("syncQueueLog", { where, skip, take });
  }

  @Query(() => Int, { name: "syncQueueLogsCount" })
  syncQueueLogsCount(@Args('where', { type: () => SyncQueueLogWhereInput, nullable: true }) where?: SyncQueueLogWhereInput) {
    return this.crud.count("syncQueueLog", where);
  }

  @Query(() => SyncQueueLog, { name: "syncQueueLog", nullable: true })
  syncQueueLog(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("syncQueueLog", id);
  }

  @Mutation(() => SyncQueueLog, { name: "createSyncQueueLog" })
  createSyncQueueLog(@Args('data', { type: () => SyncQueueLogCreateInput }) data: SyncQueueLogCreateInput) {
    return this.crud.create("syncQueueLog", data);
  }

  @Mutation(() => SyncQueueLog, { name: "updateSyncQueueLog" })
  updateSyncQueueLog(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => SyncQueueLogUpdateInput }) data: SyncQueueLogUpdateInput,
  ) {
    return this.crud.update("syncQueueLog", id, data, true);
  }

  @Mutation(() => SyncQueueLog, { name: "deleteSyncQueueLog" })
  deleteSyncQueueLog(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("syncQueueLog", id);
  }

  @ResolveField("user", () => User)
  user(@Parent() parent: SyncQueueLog) {
    return parent.userId == null ? null : this.crud.findById("user", parent.userId);
  }

  @ResolveField("reviewedByUser", () => User, { nullable: true })
  reviewedByUser(@Parent() parent: SyncQueueLog) {
    return parent.reviewedBy == null ? null : this.crud.findById("user", parent.reviewedBy);
  }
}
