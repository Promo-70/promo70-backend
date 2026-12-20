// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { Permission, RolePermission } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => Permission)
export class PermissionResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("rolePermissions", () => [RolePermission])
  rolePermissions(
    @Parent() parent: Permission,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("rolePermission", { where: { permissionId: parent.id }, skip, take });
  }
}
