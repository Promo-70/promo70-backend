// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { SystemParameterCreateInput, SystemParameterUpdateInput, SystemParameterWhereInput } from '../inputs.js';
import { SystemParameter, User } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => SystemParameter)
export class SystemParameterResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [SystemParameter], { name: "systemParameters" })
  systemParameters(
    @Args('where', { type: () => SystemParameterWhereInput, nullable: true }) where?: SystemParameterWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("systemParameter", { where, skip, take });
  }

  @Query(() => Int, { name: "systemParametersCount" })
  systemParametersCount(@Args('where', { type: () => SystemParameterWhereInput, nullable: true }) where?: SystemParameterWhereInput) {
    return this.crud.count("systemParameter", where);
  }

  @Query(() => SystemParameter, { name: "systemParameter", nullable: true })
  systemParameter(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("systemParameter", id);
  }

  @Mutation(() => SystemParameter, { name: "createSystemParameter" })
  createSystemParameter(@Args('data', { type: () => SystemParameterCreateInput }) data: SystemParameterCreateInput) {
    return this.crud.create("systemParameter", data);
  }

  @Mutation(() => SystemParameter, { name: "updateSystemParameter" })
  updateSystemParameter(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => SystemParameterUpdateInput }) data: SystemParameterUpdateInput,
  ) {
    return this.crud.update("systemParameter", id, data, true);
  }

  @Mutation(() => SystemParameter, { name: "deleteSystemParameter" })
  deleteSystemParameter(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("systemParameter", id);
  }

  @ResolveField("updatedByUser", () => User, { nullable: true })
  updatedByUser(@Parent() parent: SystemParameter) {
    return parent.updatedBy == null ? null : this.crud.findById("user", parent.updatedBy);
  }
}
