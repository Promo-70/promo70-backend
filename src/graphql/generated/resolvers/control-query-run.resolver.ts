// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { ControlQueryRunCreateInput, ControlQueryRunUpdateInput, ControlQueryRunWhereInput } from '../inputs.js';
import { ControlQueryRun, ControlQuery, TechnicalSource } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => ControlQueryRun)
export class ControlQueryRunResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [ControlQueryRun], { name: "controlQueryRuns" })
  controlQueryRuns(
    @Args('where', { type: () => ControlQueryRunWhereInput, nullable: true }) where?: ControlQueryRunWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("controlQueryRun", { where, skip, take });
  }

  @Query(() => Int, { name: "controlQueryRunsCount" })
  controlQueryRunsCount(@Args('where', { type: () => ControlQueryRunWhereInput, nullable: true }) where?: ControlQueryRunWhereInput) {
    return this.crud.count("controlQueryRun", where);
  }

  @Query(() => ControlQueryRun, { name: "controlQueryRun", nullable: true })
  controlQueryRun(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("controlQueryRun", id);
  }

  @Mutation(() => ControlQueryRun, { name: "createControlQueryRun" })
  createControlQueryRun(@Args('data', { type: () => ControlQueryRunCreateInput }) data: ControlQueryRunCreateInput) {
    return this.crud.create("controlQueryRun", data);
  }

  @Mutation(() => ControlQueryRun, { name: "updateControlQueryRun" })
  updateControlQueryRun(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => ControlQueryRunUpdateInput }) data: ControlQueryRunUpdateInput,
  ) {
    return this.crud.update("controlQueryRun", id, data, false);
  }

  @Mutation(() => ControlQueryRun, { name: "deleteControlQueryRun" })
  deleteControlQueryRun(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("controlQueryRun", id);
  }

  @ResolveField("controlQuery", () => ControlQuery)
  controlQuery(@Parent() parent: ControlQueryRun) {
    return parent.controlQueryId == null ? null : this.crud.findById("controlQuery", parent.controlQueryId);
  }

  @ResolveField("technicalSource", () => TechnicalSource)
  technicalSource(@Parent() parent: ControlQueryRun) {
    return parent.technicalSourceId == null ? null : this.crud.findById("technicalSource", parent.technicalSourceId);
  }
}
