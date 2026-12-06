// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { NotificationLogCreateInput, NotificationLogUpdateInput, NotificationLogWhereInput } from '../inputs.js';
import { NotificationLog, User } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => NotificationLog)
export class NotificationLogResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [NotificationLog], { name: "notificationLogs" })
  notificationLogs(
    @Args('where', { type: () => NotificationLogWhereInput, nullable: true }) where?: NotificationLogWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("notificationLog", { where, skip, take });
  }

  @Query(() => Int, { name: "notificationLogsCount" })
  notificationLogsCount(@Args('where', { type: () => NotificationLogWhereInput, nullable: true }) where?: NotificationLogWhereInput) {
    return this.crud.count("notificationLog", where);
  }

  @Query(() => NotificationLog, { name: "notificationLog", nullable: true })
  notificationLog(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("notificationLog", id);
  }

  @Mutation(() => NotificationLog, { name: "createNotificationLog" })
  createNotificationLog(@Args('data', { type: () => NotificationLogCreateInput }) data: NotificationLogCreateInput) {
    return this.crud.create("notificationLog", data);
  }

  @Mutation(() => NotificationLog, { name: "updateNotificationLog" })
  updateNotificationLog(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => NotificationLogUpdateInput }) data: NotificationLogUpdateInput,
  ) {
    return this.crud.update("notificationLog", id, data, false);
  }

  @Mutation(() => NotificationLog, { name: "deleteNotificationLog" })
  deleteNotificationLog(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("notificationLog", id);
  }

  @ResolveField("user", () => User)
  user(@Parent() parent: NotificationLog) {
    return parent.userId == null ? null : this.crud.findById("user", parent.userId);
  }
}
