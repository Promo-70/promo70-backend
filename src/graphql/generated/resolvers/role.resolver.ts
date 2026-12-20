// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { Role, RolePermission, UserRole, ProcedureRoleAccess } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => Role)
export class RoleResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("rolePermissions", () => [RolePermission])
  rolePermissions(
    @Parent() parent: Role,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("rolePermission", { where: { roleId: parent.id }, skip, take });
  }

  @ResolveField("userRoles", () => [UserRole])
  userRoles(
    @Parent() parent: Role,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("userRole", { where: { roleId: parent.id }, skip, take });
  }

  @ResolveField("procedureRoleAccesses", () => [ProcedureRoleAccess])
  procedureRoleAccesses(
    @Parent() parent: Role,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("procedureRoleAccess", { where: { roleId: parent.id }, skip, take });
  }
}
