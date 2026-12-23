// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { KnowledgeChunk, TechnicalSource, ProcedureDocument } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => KnowledgeChunk)
export class KnowledgeChunkResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("technicalSource", () => TechnicalSource, { nullable: true })
  technicalSource(@Parent() parent: KnowledgeChunk) {
    return parent.technicalSourceId == null ? null : this.crud.findById("technicalSource", parent.technicalSourceId);
  }

  @ResolveField("procedureDocument", () => ProcedureDocument, { nullable: true })
  procedureDocument(@Parent() parent: KnowledgeChunk) {
    return parent.procedureDocumentId == null ? null : this.crud.findById("procedureDocument", parent.procedureDocumentId);
  }
}
