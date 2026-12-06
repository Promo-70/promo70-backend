// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { ControlQueryCreateInput, ControlQueryUpdateInput, ControlQueryWhereInput } from '../inputs.js';
import { ControlQuery, TechnicalSource, Product, ProductCategory, User, ControlQueryRun } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => ControlQuery)
export class ControlQueryResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [ControlQuery], { name: "controlQueries" })
  controlQueries(
    @Args('where', { type: () => ControlQueryWhereInput, nullable: true }) where?: ControlQueryWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("controlQuery", { where, skip, take });
  }

  @Query(() => Int, { name: "controlQueriesCount" })
  controlQueriesCount(@Args('where', { type: () => ControlQueryWhereInput, nullable: true }) where?: ControlQueryWhereInput) {
    return this.crud.count("controlQuery", where);
  }

  @Query(() => ControlQuery, { name: "controlQuery", nullable: true })
  controlQuery(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("controlQuery", id);
  }

  @Mutation(() => ControlQuery, { name: "createControlQuery" })
  createControlQuery(@Args('data', { type: () => ControlQueryCreateInput }) data: ControlQueryCreateInput) {
    return this.crud.create("controlQuery", data);
  }

  @Mutation(() => ControlQuery, { name: "updateControlQuery" })
  updateControlQuery(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => ControlQueryUpdateInput }) data: ControlQueryUpdateInput,
  ) {
    return this.crud.update("controlQuery", id, data, false);
  }

  @Mutation(() => ControlQuery, { name: "deleteControlQuery" })
  deleteControlQuery(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("controlQuery", id);
  }

  @ResolveField("technicalSource", () => TechnicalSource)
  technicalSource(@Parent() parent: ControlQuery) {
    return parent.technicalSourceId == null ? null : this.crud.findById("technicalSource", parent.technicalSourceId);
  }

  @ResolveField("expectedProduct", () => Product, { nullable: true })
  expectedProduct(@Parent() parent: ControlQuery) {
    return parent.expectedProductId == null ? null : this.crud.findById("product", parent.expectedProductId);
  }

  @ResolveField("category", () => ProductCategory, { nullable: true })
  category(@Parent() parent: ControlQuery) {
    return parent.categoryId == null ? null : this.crud.findById("productCategory", parent.categoryId);
  }

  @ResolveField("createdByUser", () => User)
  createdByUser(@Parent() parent: ControlQuery) {
    return parent.createdBy == null ? null : this.crud.findById("user", parent.createdBy);
  }

  @ResolveField("controlQueryRuns", () => [ControlQueryRun])
  controlQueryRuns(
    @Parent() parent: ControlQuery,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("controlQueryRun", { where: { controlQueryId: parent.id }, skip, take });
  }
}
