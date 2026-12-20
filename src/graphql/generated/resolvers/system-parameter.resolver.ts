// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { SystemParameter, User } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => SystemParameter)
export class SystemParameterResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("updatedByUser", () => User, { nullable: true })
  updatedByUser(@Parent() parent: SystemParameter) {
    return parent.updatedBy == null ? null : this.crud.findById("user", parent.updatedBy);
  }
}
