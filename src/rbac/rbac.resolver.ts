import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Mutation, Query, Resolver } from '@nestjs/graphql';
import { auditActor } from '../common/audit.js';
import type { AuthUser } from '../auth/auth.repository.js';
import { Permission, Role, RolePermission, UserRole } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { RbacAdminService } from './rbac-admin.service.js';
import type { RbacContext } from './rbac.types.js';

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Self-inspection (`myPermissions`) and RBAC administration (`rbac.manage`).
 * Access rules live in `src/rbac/rules.ts`.
 */
@Resolver()
export class RbacResolver {
  constructor(private readonly admin: RbacAdminService) {}

  @Query(() => [String], { description: 'Effective permissions of the signed-in user with wildcards expanded' })
  myPermissions(@CurrentUser() user: AuthUser, @Context() ctx: RbacContext) {
    return this.admin.expandedPermissionsForUser(ctx, user);
  }

  @Query(() => [Role], { description: 'Lists roles ordered by code. Requires rbac.manage' })
  roles(@Args('isActive', { type: () => Boolean, nullable: true }) isActive?: boolean | null) {
    return this.admin.listRoles(isActive);
  }

  @Query(() => [Permission], { description: 'Lists permissions ordered by module and code. Requires rbac.manage' })
  permissions(@Args('module', { type: () => String, nullable: true }) module?: string | null) {
    return this.admin.listPermissions(module);
  }

  @Mutation(() => UserRole, { description: 'Assigns a role to a user and invalidates that user cache. Requires rbac.manage. Audited' })
  assignRole(
    @Args('userId', { type: () => BigIntScalar }) userId: bigint,
    @Args('roleCode', { type: () => String }) roleCode: string,
    @Args('reason', { type: () => String, nullable: true, description: 'Why it changes; kept in the audit log' })
    reason: string | null | undefined,
    @CurrentUser() actor: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.admin.assignRole(userId, roleCode, auditActor(actor, ctx), reason);
  }

  @Mutation(() => Boolean, { description: 'Revokes a role from a user and invalidates that user cache. Requires rbac.manage' })
  revokeRole(
    @Args('userId', { type: () => BigIntScalar }) userId: bigint,
    @Args('roleCode', { type: () => String }) roleCode: string,
    @Args('reason', { type: () => String, nullable: true, description: 'Why it changes; kept in the audit log' })
    reason: string | null | undefined,
    @CurrentUser() actor: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.admin.revokeRole(userId, roleCode, auditActor(actor, ctx), reason);
  }

  @Mutation(() => RolePermission, { description: 'Grants a permission to a role and bumps cache version. Requires rbac.manage' })
  grantPermission(
    @Args('roleCode', { type: () => String }) roleCode: string,
    @Args('permissionCode', { type: () => String }) permissionCode: string,
    @Args('reason', { type: () => String, nullable: true, description: 'Why it changes; kept in the audit log' })
    reason: string | null | undefined,
    @CurrentUser() actor: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.admin.grantPermission(roleCode, permissionCode, auditActor(actor, ctx), reason);
  }

  @Mutation(() => Boolean, { description: 'Revokes a permission from a role and bumps cache version. Requires rbac.manage' })
  revokePermission(
    @Args('roleCode', { type: () => String }) roleCode: string,
    @Args('permissionCode', { type: () => String }) permissionCode: string,
    @Args('reason', { type: () => String, nullable: true, description: 'Why it changes; kept in the audit log' })
    reason: string | null | undefined,
    @CurrentUser() actor: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.admin.revokePermission(roleCode, permissionCode, auditActor(actor, ctx), reason);
  }
}
