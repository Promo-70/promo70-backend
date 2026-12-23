// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { AuditLog, User } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => AuditLog)
export class AuditLogResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("user", () => User, { nullable: true })
  user(@Parent() parent: AuditLog) {
    return parent.userId == null ? null : this.crud.findById("user", parent.userId);
  }
}
