// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { UserRole, User, Role } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => UserRole)
export class UserRoleResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("user", () => User)
  user(@Parent() parent: UserRole) {
    return parent.userId == null ? null : this.crud.findById("user", parent.userId);
  }

  @ResolveField("role", () => Role)
  role(@Parent() parent: UserRole) {
    return parent.roleId == null ? null : this.crud.findById("role", parent.roleId);
  }

  @ResolveField("assignedByUser", () => User, { nullable: true })
  assignedByUser(@Parent() parent: UserRole) {
    return parent.assignedBy == null ? null : this.crud.findById("user", parent.assignedBy);
  }
}
