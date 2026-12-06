// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { POSCreateInput, POSUpdateInput, POSWhereInput } from '../inputs.js';
import { POS, Warehouse, POSSession } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => POS)
export class POSResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [POS], { name: "poses" })
  poses(
    @Args('where', { type: () => POSWhereInput, nullable: true }) where?: POSWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("pOS", { where, skip, take });
  }

  @Query(() => Int, { name: "posesCount" })
  posesCount(@Args('where', { type: () => POSWhereInput, nullable: true }) where?: POSWhereInput) {
    return this.crud.count("pOS", where);
  }

  @Query(() => POS, { name: "pos", nullable: true })
  pos(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("pOS", id);
  }

  @Mutation(() => POS, { name: "createPOS" })
  createPOS(@Args('data', { type: () => POSCreateInput }) data: POSCreateInput) {
    return this.crud.create("pOS", data);
  }

  @Mutation(() => POS, { name: "updatePOS" })
  updatePOS(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => POSUpdateInput }) data: POSUpdateInput,
  ) {
    return this.crud.update("pOS", id, data, true);
  }

  @Mutation(() => POS, { name: "deletePOS" })
  deletePOS(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("pOS", id);
  }

  @ResolveField("warehouse", () => Warehouse)
  warehouse(@Parent() parent: POS) {
    return parent.warehouseId == null ? null : this.crud.findById("warehouse", parent.warehouseId);
  }

  @ResolveField("posSessions", () => [POSSession])
  posSessions(
    @Parent() parent: POS,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("pOSSession", { where: { posId: parent.id }, skip, take });
  }
}
