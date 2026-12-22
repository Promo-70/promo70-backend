// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { TechnicalSource, User, ProductAlternateCode, ProductEquivalence, ProductCompatibility, KnowledgeChunk, ControlQuery, ControlQueryRun } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => TechnicalSource)
export class TechnicalSourceResolver {
  constructor(private readonly crud: CrudService) {}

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
