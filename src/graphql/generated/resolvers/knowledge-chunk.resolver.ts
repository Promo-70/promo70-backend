// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { KnowledgeChunkCreateInput, KnowledgeChunkUpdateInput, KnowledgeChunkWhereInput } from '../inputs.js';
import { KnowledgeChunk, TechnicalSource, ProcedureDocument } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => KnowledgeChunk)
export class KnowledgeChunkResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [KnowledgeChunk], { name: "knowledgeChunks" })
  knowledgeChunks(
    @Args('where', { type: () => KnowledgeChunkWhereInput, nullable: true }) where?: KnowledgeChunkWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("knowledgeChunk", { where, skip, take });
  }

  @Query(() => Int, { name: "knowledgeChunksCount" })
  knowledgeChunksCount(@Args('where', { type: () => KnowledgeChunkWhereInput, nullable: true }) where?: KnowledgeChunkWhereInput) {
    return this.crud.count("knowledgeChunk", where);
  }

  @Query(() => KnowledgeChunk, { name: "knowledgeChunk", nullable: true })
  knowledgeChunk(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("knowledgeChunk", id);
  }

  @Mutation(() => KnowledgeChunk, { name: "updateKnowledgeChunk" })
  updateKnowledgeChunk(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => KnowledgeChunkUpdateInput }) data: KnowledgeChunkUpdateInput,
  ) {
    return this.crud.update("knowledgeChunk", id, data, true);
  }

  @Mutation(() => KnowledgeChunk, { name: "deleteKnowledgeChunk" })
  deleteKnowledgeChunk(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("knowledgeChunk", id);
  }

  @ResolveField("technicalSource", () => TechnicalSource, { nullable: true })
  technicalSource(@Parent() parent: KnowledgeChunk) {
    return parent.technicalSourceId == null ? null : this.crud.findById("technicalSource", parent.technicalSourceId);
  }

  @ResolveField("procedureDocument", () => ProcedureDocument, { nullable: true })
  procedureDocument(@Parent() parent: KnowledgeChunk) {
    return parent.procedureDocumentId == null ? null : this.crud.findById("procedureDocument", parent.procedureDocumentId);
  }
}
