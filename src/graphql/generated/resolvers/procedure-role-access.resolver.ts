// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { ProcedureRoleAccess, ProcedureDocument, Role } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => ProcedureRoleAccess)
export class ProcedureRoleAccessResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("procedureDocument", () => ProcedureDocument)
  procedureDocument(@Parent() parent: ProcedureRoleAccess) {
    return parent.procedureDocumentId == null ? null : this.crud.findById("procedureDocument", parent.procedureDocumentId);
  }

  @ResolveField("role", () => Role)
  role(@Parent() parent: ProcedureRoleAccess) {
    return parent.roleId == null ? null : this.crud.findById("role", parent.roleId);
  }
}
