// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PermissionCreateInput, PermissionUpdateInput, PermissionWhereInput } from '../inputs.js';
import { Permission, RolePermission } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Permission)
export class PermissionResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Permission], { name: "permissions" })
  permissions(
    @Args('where', { type: () => PermissionWhereInput, nullable: true }) where?: PermissionWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("permission", { where, skip, take });
  }

  @Query(() => Int, { name: "permissionsCount" })
  permissionsCount(@Args('where', { type: () => PermissionWhereInput, nullable: true }) where?: PermissionWhereInput) {
    return this.crud.count("permission", where);
  }

  @Query(() => Permission, { name: "permission", nullable: true })
  permission(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("permission", id);
  }

  @Mutation(() => Permission, { name: "createPermission" })
  createPermission(@Args('data', { type: () => PermissionCreateInput }) data: PermissionCreateInput) {
    return this.crud.create("permission", data);
  }

  @Mutation(() => Permission, { name: "updatePermission" })
  updatePermission(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PermissionUpdateInput }) data: PermissionUpdateInput,
  ) {
    return this.crud.update("permission", id, data, false);
  }

  @Mutation(() => Permission, { name: "deletePermission" })
  deletePermission(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("permission", id);
  }

  @ResolveField("rolePermissions", () => [RolePermission])
  rolePermissions(
    @Parent() parent: Permission,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("rolePermission", { where: { permissionId: parent.id }, skip, take });
  }
}
