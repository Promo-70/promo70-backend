// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { ProcedureDocument, User, KnowledgeChunk, ProcedureRoleAccess, SupervisedPractice } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => ProcedureDocument)
export class ProcedureDocumentResolver {
  constructor(private readonly crud: CrudService) {}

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
