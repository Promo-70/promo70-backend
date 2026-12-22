// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { ControlQueryRun, ControlQuery, TechnicalSource } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => ControlQueryRun)
export class ControlQueryRunResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("controlQuery", () => ControlQuery)
  controlQuery(@Parent() parent: ControlQueryRun) {
    return parent.controlQueryId == null ? null : this.crud.findById("controlQuery", parent.controlQueryId);
  }

  @ResolveField("technicalSource", () => TechnicalSource)
  technicalSource(@Parent() parent: ControlQueryRun) {
    return parent.technicalSourceId == null ? null : this.crud.findById("technicalSource", parent.technicalSourceId);
  }
}
