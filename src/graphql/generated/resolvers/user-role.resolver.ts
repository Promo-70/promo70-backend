// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { UserRoleCreateInput, UserRoleUpdateInput, UserRoleWhereInput } from '../inputs.js';
import { UserRole, User, Role } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => UserRole)
export class UserRoleResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [UserRole], { name: "userRoles" })
  userRoles(
    @Args('where', { type: () => UserRoleWhereInput, nullable: true }) where?: UserRoleWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("userRole", { where, skip, take });
  }

  @Query(() => Int, { name: "userRolesCount" })
  userRolesCount(@Args('where', { type: () => UserRoleWhereInput, nullable: true }) where?: UserRoleWhereInput) {
    return this.crud.count("userRole", where);
  }

  @Query(() => UserRole, { name: "userRole", nullable: true })
  userRole(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("userRole", id);
  }

  @Mutation(() => UserRole, { name: "createUserRole" })
  createUserRole(@Args('data', { type: () => UserRoleCreateInput }) data: UserRoleCreateInput) {
    return this.crud.create("userRole", data);
  }

  @Mutation(() => UserRole, { name: "updateUserRole" })
  updateUserRole(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => UserRoleUpdateInput }) data: UserRoleUpdateInput,
  ) {
    return this.crud.update("userRole", id, data, false);
  }

  @Mutation(() => UserRole, { name: "deleteUserRole" })
  deleteUserRole(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("userRole", id);
  }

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
