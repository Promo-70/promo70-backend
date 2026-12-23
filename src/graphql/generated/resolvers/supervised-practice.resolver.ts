// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { SupervisedPractice, User, ProcedureDocument } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => SupervisedPractice)
export class SupervisedPracticeResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("traineeUser", () => User)
  traineeUser(@Parent() parent: SupervisedPractice) {
    return parent.traineeUserId == null ? null : this.crud.findById("user", parent.traineeUserId);
  }

  @ResolveField("supervisorUser", () => User)
  supervisorUser(@Parent() parent: SupervisedPractice) {
    return parent.supervisorUserId == null ? null : this.crud.findById("user", parent.supervisorUserId);
  }

  @ResolveField("procedureDocument", () => ProcedureDocument)
  procedureDocument(@Parent() parent: SupervisedPractice) {
    return parent.procedureDocumentId == null ? null : this.crud.findById("procedureDocument", parent.procedureDocumentId);
  }
}
