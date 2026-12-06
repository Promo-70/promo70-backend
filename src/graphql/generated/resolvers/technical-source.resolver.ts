// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { TechnicalSourceCreateInput, TechnicalSourceUpdateInput, TechnicalSourceWhereInput } from '../inputs.js';
import { TechnicalSource, User, ProductAlternateCode, ProductEquivalence, ProductCompatibility, KnowledgeChunk, ControlQuery, ControlQueryRun } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => TechnicalSource)
export class TechnicalSourceResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [TechnicalSource], { name: "technicalSources" })
  technicalSources(
    @Args('where', { type: () => TechnicalSourceWhereInput, nullable: true }) where?: TechnicalSourceWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("technicalSource", { where, skip, take });
  }

  @Query(() => Int, { name: "technicalSourcesCount" })
  technicalSourcesCount(@Args('where', { type: () => TechnicalSourceWhereInput, nullable: true }) where?: TechnicalSourceWhereInput) {
    return this.crud.count("technicalSource", where);
  }

  @Query(() => TechnicalSource, { name: "technicalSource", nullable: true })
  technicalSource(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("technicalSource", id);
  }

  @Mutation(() => TechnicalSource, { name: "createTechnicalSource" })
  createTechnicalSource(@Args('data', { type: () => TechnicalSourceCreateInput }) data: TechnicalSourceCreateInput) {
    return this.crud.create("technicalSource", data);
  }

  @Mutation(() => TechnicalSource, { name: "updateTechnicalSource" })
  updateTechnicalSource(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => TechnicalSourceUpdateInput }) data: TechnicalSourceUpdateInput,
  ) {
    return this.crud.update("technicalSource", id, data, true);
  }

  @Mutation(() => TechnicalSource, { name: "deleteTechnicalSource" })
  deleteTechnicalSource(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("technicalSource", id);
  }

  @ResolveField("replacesSource", () => TechnicalSource, { nullable: true })
  replacesSource(@Parent() parent: TechnicalSource) {
    return parent.replacesSourceId == null ? null : this.crud.findById("technicalSource", parent.replacesSourceId);
  }

  @ResolveField("publishedByUser", () => User, { nullable: true })
  publishedByUser(@Parent() parent: TechnicalSource) {
    return parent.publishedBy == null ? null : this.crud.findById("user", parent.publishedBy);
  }

  @ResolveField("uploadedByUser", () => User)
  uploadedByUser(@Parent() parent: TechnicalSource) {
    return parent.uploadedBy == null ? null : this.crud.findById("user", parent.uploadedBy);
  }

  @ResolveField("technicalSourceAsReplacesSource", () => TechnicalSource, { nullable: true })
  technicalSourceAsReplacesSource(@Parent() parent: TechnicalSource) {
    return this.crud.findFirst("technicalSource", { replacesSourceId: parent.id });
  }

  @ResolveField("productAlternateCodes", () => [ProductAlternateCode])
  productAlternateCodes(
    @Parent() parent: TechnicalSource,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productAlternateCode", { where: { technicalSourceId: parent.id }, skip, take });
  }

  @ResolveField("productEquivalences", () => [ProductEquivalence])
  productEquivalences(
    @Parent() parent: TechnicalSource,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productEquivalence", { where: { technicalSourceId: parent.id }, skip, take });
  }

  @ResolveField("productCompatibilities", () => [ProductCompatibility])
  productCompatibilities(
    @Parent() parent: TechnicalSource,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productCompatibility", { where: { technicalSourceId: parent.id }, skip, take });
  }

  @ResolveField("knowledgeChunks", () => [KnowledgeChunk])
  knowledgeChunks(
    @Parent() parent: TechnicalSource,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("knowledgeChunk", { where: { technicalSourceId: parent.id }, skip, take });
  }

  @ResolveField("controlQueries", () => [ControlQuery])
  controlQueries(
    @Parent() parent: TechnicalSource,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("controlQuery", { where: { technicalSourceId: parent.id }, skip, take });
  }

  @ResolveField("controlQueryRuns", () => [ControlQueryRun])
  controlQueryRuns(
    @Parent() parent: TechnicalSource,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("controlQueryRun", { where: { technicalSourceId: parent.id }, skip, take });
  }
}
