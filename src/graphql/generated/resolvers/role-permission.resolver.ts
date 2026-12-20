// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { RolePermission, Role, Permission } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => RolePermission)
export class RolePermissionResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("role", () => Role)
  role(@Parent() parent: RolePermission) {
    return parent.roleId == null ? null : this.crud.findById("role", parent.roleId);
  }

  @ResolveField("permission", () => Permission)
  permission(@Parent() parent: RolePermission) {
    return parent.permissionId == null ? null : this.crud.findById("permission", parent.permissionId);
  }
}
