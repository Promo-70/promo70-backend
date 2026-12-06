// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { AssistantQueryCreateInput, AssistantQueryUpdateInput, AssistantQueryWhereInput } from '../inputs.js';
import { AssistantQuery, User, Product } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => AssistantQuery)
export class AssistantQueryResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [AssistantQuery], { name: "assistantQueries" })
  assistantQueries(
    @Args('where', { type: () => AssistantQueryWhereInput, nullable: true }) where?: AssistantQueryWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("assistantQuery", { where, skip, take });
  }

  @Query(() => Int, { name: "assistantQueriesCount" })
  assistantQueriesCount(@Args('where', { type: () => AssistantQueryWhereInput, nullable: true }) where?: AssistantQueryWhereInput) {
    return this.crud.count("assistantQuery", where);
  }

  @Query(() => AssistantQuery, { name: "assistantQuery", nullable: true })
  assistantQuery(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("assistantQuery", id);
  }

  @Mutation(() => AssistantQuery, { name: "createAssistantQuery" })
  createAssistantQuery(@Args('data', { type: () => AssistantQueryCreateInput }) data: AssistantQueryCreateInput) {
    return this.crud.create("assistantQuery", data);
  }

  @Mutation(() => AssistantQuery, { name: "updateAssistantQuery" })
  updateAssistantQuery(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => AssistantQueryUpdateInput }) data: AssistantQueryUpdateInput,
  ) {
    return this.crud.update("assistantQuery", id, data, true);
  }

  @Mutation(() => AssistantQuery, { name: "deleteAssistantQuery" })
  deleteAssistantQuery(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("assistantQuery", id);
  }

  @ResolveField("user", () => User, { nullable: true })
  user(@Parent() parent: AssistantQuery) {
    return parent.userId == null ? null : this.crud.findById("user", parent.userId);
  }

  @ResolveField("chosenProduct", () => Product, { nullable: true })
  chosenProduct(@Parent() parent: AssistantQuery) {
    return parent.chosenProductId == null ? null : this.crud.findById("product", parent.chosenProductId);
  }
}
