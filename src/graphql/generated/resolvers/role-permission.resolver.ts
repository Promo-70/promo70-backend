// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { RolePermissionCreateInput, RolePermissionUpdateInput, RolePermissionWhereInput } from '../inputs.js';
import { RolePermission, Role, Permission } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => RolePermission)
export class RolePermissionResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [RolePermission], { name: "rolePermissions" })
  rolePermissions(
    @Args('where', { type: () => RolePermissionWhereInput, nullable: true }) where?: RolePermissionWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("rolePermission", { where, skip, take });
  }

  @Query(() => Int, { name: "rolePermissionsCount" })
  rolePermissionsCount(@Args('where', { type: () => RolePermissionWhereInput, nullable: true }) where?: RolePermissionWhereInput) {
    return this.crud.count("rolePermission", where);
  }

  @Query(() => RolePermission, { name: "rolePermission", nullable: true })
  rolePermission(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("rolePermission", id);
  }

  @Mutation(() => RolePermission, { name: "createRolePermission" })
  createRolePermission(@Args('data', { type: () => RolePermissionCreateInput }) data: RolePermissionCreateInput) {
    return this.crud.create("rolePermission", data);
  }

  @Mutation(() => RolePermission, { name: "updateRolePermission" })
  updateRolePermission(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => RolePermissionUpdateInput }) data: RolePermissionUpdateInput,
  ) {
    return this.crud.update("rolePermission", id, data, false);
  }

  @Mutation(() => RolePermission, { name: "deleteRolePermission" })
  deleteRolePermission(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("rolePermission", id);
  }

  @ResolveField("role", () => Role)
  role(@Parent() parent: RolePermission) {
    return parent.roleId == null ? null : this.crud.findById("role", parent.roleId);
  }

  @ResolveField("permission", () => Permission)
  permission(@Parent() parent: RolePermission) {
    return parent.permissionId == null ? null : this.crud.findById("permission", parent.permissionId);
  }
}
