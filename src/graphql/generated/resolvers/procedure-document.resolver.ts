// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { ProcedureDocumentCreateInput, ProcedureDocumentUpdateInput, ProcedureDocumentWhereInput } from '../inputs.js';
import { ProcedureDocument, User, KnowledgeChunk, ProcedureRoleAccess, SupervisedPractice } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => ProcedureDocument)
export class ProcedureDocumentResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [ProcedureDocument], { name: "procedureDocuments" })
  procedureDocuments(
    @Args('where', { type: () => ProcedureDocumentWhereInput, nullable: true }) where?: ProcedureDocumentWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("procedureDocument", { where, skip, take });
  }

  @Query(() => Int, { name: "procedureDocumentsCount" })
  procedureDocumentsCount(@Args('where', { type: () => ProcedureDocumentWhereInput, nullable: true }) where?: ProcedureDocumentWhereInput) {
    return this.crud.count("procedureDocument", where);
  }

  @Query(() => ProcedureDocument, { name: "procedureDocument", nullable: true })
  procedureDocument(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("procedureDocument", id);
  }

  @Mutation(() => ProcedureDocument, { name: "createProcedureDocument" })
  createProcedureDocument(@Args('data', { type: () => ProcedureDocumentCreateInput }) data: ProcedureDocumentCreateInput) {
    return this.crud.create("procedureDocument", data);
  }

  @Mutation(() => ProcedureDocument, { name: "updateProcedureDocument" })
  updateProcedureDocument(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => ProcedureDocumentUpdateInput }) data: ProcedureDocumentUpdateInput,
  ) {
    return this.crud.update("procedureDocument", id, data, false);
  }

  @Mutation(() => ProcedureDocument, { name: "deleteProcedureDocument" })
  deleteProcedureDocument(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("procedureDocument", id);
  }

  @ResolveField("replacesDocument", () => ProcedureDocument, { nullable: true })
  replacesDocument(@Parent() parent: ProcedureDocument) {
    return parent.replacesDocumentId == null ? null : this.crud.findById("procedureDocument", parent.replacesDocumentId);
  }

  @ResolveField("publishedByUser", () => User)
  publishedByUser(@Parent() parent: ProcedureDocument) {
    return parent.publishedBy == null ? null : this.crud.findById("user", parent.publishedBy);
  }

  @ResolveField("knowledgeChunks", () => [KnowledgeChunk])
  knowledgeChunks(
    @Parent() parent: ProcedureDocument,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("knowledgeChunk", { where: { procedureDocumentId: parent.id }, skip, take });
  }

  @ResolveField("procedureDocumentsAsReplacesDocument", () => [ProcedureDocument])
  procedureDocumentsAsReplacesDocument(
    @Parent() parent: ProcedureDocument,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("procedureDocument", { where: { replacesDocumentId: parent.id }, skip, take });
  }

  @ResolveField("procedureRoleAccesses", () => [ProcedureRoleAccess])
  procedureRoleAccesses(
    @Parent() parent: ProcedureDocument,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("procedureRoleAccess", { where: { procedureDocumentId: parent.id }, skip, take });
  }

  @ResolveField("supervisedPractices", () => [SupervisedPractice])
  supervisedPractices(
    @Parent() parent: ProcedureDocument,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("supervisedPractice", { where: { procedureDocumentId: parent.id }, skip, take });
  }
}
