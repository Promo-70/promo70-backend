// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { RoleCreateInput, RoleUpdateInput, RoleWhereInput } from '../inputs.js';
import { Role, RolePermission, UserRole, ProcedureRoleAccess } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Role)
export class RoleResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Role], { name: "roles" })
  roles(
    @Args('where', { type: () => RoleWhereInput, nullable: true }) where?: RoleWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("role", { where, skip, take });
  }

  @Query(() => Int, { name: "rolesCount" })
  rolesCount(@Args('where', { type: () => RoleWhereInput, nullable: true }) where?: RoleWhereInput) {
    return this.crud.count("role", where);
  }

  @Query(() => Role, { name: "role", nullable: true })
  role(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("role", id);
  }

  @Mutation(() => Role, { name: "createRole" })
  createRole(@Args('data', { type: () => RoleCreateInput }) data: RoleCreateInput) {
    return this.crud.create("role", data);
  }

  @Mutation(() => Role, { name: "updateRole" })
  updateRole(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => RoleUpdateInput }) data: RoleUpdateInput,
  ) {
    return this.crud.update("role", id, data, true);
  }

  @Mutation(() => Role, { name: "deleteRole" })
  deleteRole(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("role", id);
  }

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
