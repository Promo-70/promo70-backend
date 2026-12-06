// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { AuditLogCreateInput, AuditLogUpdateInput, AuditLogWhereInput } from '../inputs.js';
import { AuditLog, User } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => AuditLog)
export class AuditLogResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [AuditLog], { name: "auditLogs" })
  auditLogs(
    @Args('where', { type: () => AuditLogWhereInput, nullable: true }) where?: AuditLogWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("auditLog", { where, skip, take });
  }

  @Query(() => Int, { name: "auditLogsCount" })
  auditLogsCount(@Args('where', { type: () => AuditLogWhereInput, nullable: true }) where?: AuditLogWhereInput) {
    return this.crud.count("auditLog", where);
  }

  @Query(() => AuditLog, { name: "auditLog", nullable: true })
  auditLog(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("auditLog", id);
  }

  @Mutation(() => AuditLog, { name: "createAuditLog" })
  createAuditLog(@Args('data', { type: () => AuditLogCreateInput }) data: AuditLogCreateInput) {
    return this.crud.create("auditLog", data);
  }

  @Mutation(() => AuditLog, { name: "updateAuditLog" })
  updateAuditLog(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => AuditLogUpdateInput }) data: AuditLogUpdateInput,
  ) {
    return this.crud.update("auditLog", id, data, false);
  }

  @Mutation(() => AuditLog, { name: "deleteAuditLog" })
  deleteAuditLog(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("auditLog", id);
  }

  @ResolveField("user", () => User, { nullable: true })
  user(@Parent() parent: AuditLog) {
    return parent.userId == null ? null : this.crud.findById("user", parent.userId);
  }
}
