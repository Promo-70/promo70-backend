// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { POSSessionCreateInput, POSSessionUpdateInput, POSSessionWhereInput } from '../inputs.js';
import { POSSession, POS, User, Sale, Payment, POSSessionLine } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => POSSession)
export class POSSessionResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [POSSession], { name: "posSessions" })
  posSessions(
    @Args('where', { type: () => POSSessionWhereInput, nullable: true }) where?: POSSessionWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("pOSSession", { where, skip, take });
  }

  @Query(() => Int, { name: "posSessionsCount" })
  posSessionsCount(@Args('where', { type: () => POSSessionWhereInput, nullable: true }) where?: POSSessionWhereInput) {
    return this.crud.count("pOSSession", where);
  }

  @Query(() => POSSession, { name: "posSession", nullable: true })
  posSession(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("pOSSession", id);
  }

  @Mutation(() => POSSession, { name: "createPOSSession" })
  createPOSSession(@Args('data', { type: () => POSSessionCreateInput }) data: POSSessionCreateInput) {
    return this.crud.create("pOSSession", data);
  }

  @Mutation(() => POSSession, { name: "updatePOSSession" })
  updatePOSSession(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => POSSessionUpdateInput }) data: POSSessionUpdateInput,
  ) {
    return this.crud.update("pOSSession", id, data, true);
  }

  @Mutation(() => POSSession, { name: "deletePOSSession" })
  deletePOSSession(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("pOSSession", id);
  }

  @ResolveField("pos", () => POS)
  pos(@Parent() parent: POSSession) {
    return parent.posId == null ? null : this.crud.findById("pOS", parent.posId);
  }

  @ResolveField("cashier", () => User)
  cashier(@Parent() parent: POSSession) {
    return parent.cashierId == null ? null : this.crud.findById("user", parent.cashierId);
  }

  @ResolveField("differenceAuthorizedByUser", () => User, { nullable: true })
  differenceAuthorizedByUser(@Parent() parent: POSSession) {
    return parent.differenceAuthorizedBy == null ? null : this.crud.findById("user", parent.differenceAuthorizedBy);
  }

  @ResolveField("sales", () => [Sale])
  sales(
    @Parent() parent: POSSession,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { posSessionId: parent.id }, skip, take });
  }

  @ResolveField("payments", () => [Payment])
  payments(
    @Parent() parent: POSSession,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("payment", { where: { posSessionId: parent.id }, skip, take });
  }

  @ResolveField("posSessionLines", () => [POSSessionLine])
  posSessionLines(
    @Parent() parent: POSSession,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("pOSSessionLine", { where: { posSessionId: parent.id }, skip, take });
  }
}
