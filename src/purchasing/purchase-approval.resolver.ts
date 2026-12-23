import { CurrentUser } from '@nestjs/authentication';
import {
  Args,
  Context,
  ID,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { Purchase } from '../graphql/generated/models.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import { PurchaseApprovalService } from './purchase-approval.service.js';
import { PurchaseHistoryEntry } from './purchasing.types.js';

type GqlContext = Parameters<typeof auditActor>[1];

/** Review of purchase orders: pending list, approve, reject and history (SE-06). */
@Resolver(() => Purchase)
export class PurchaseApprovalResolver {
  constructor(
    private readonly approvals: PurchaseApprovalService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => [Purchase], {
    description: 'Orders waiting for approval, newest first',
  })
  pendingPurchaseOrders(
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ) {
    return this.approvals.pending(skip, take);
  }

  @Mutation(() => Purchase, {
    description:
      'PENDING_APPROVAL to APPROVED; records reviewer, time and the reason (required, RN-18). Audited',
  })
  async approvePurchaseOrder(
    @Args('publicId', { type: () => ID }) publicId: string,
    @Args('reason', { type: () => String, nullable: true })
    reason: string | null,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user!,
    );
    return this.approvals.approve(publicId, reason, auditActor(user, ctx), {
      unlimited: hasAnyPermission(granted, [
        'purchasing.order.approve.unlimited',
      ]),
    });
  }

  @Mutation(() => Purchase, {
    description:
      'PENDING_APPROVAL to REJECTED; the reason is required. Audited',
  })
  rejectPurchaseOrder(
    @Args('publicId', { type: () => ID }) publicId: string,
    @Args('reason', { type: () => String, nullable: true })
    reason: string | null,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.approvals.reject(publicId, reason, auditActor(user, ctx));
  }

  @ResolveField(() => [PurchaseHistoryEntry], {
    description: 'Creation and decisions, from the audit log, oldest first',
  })
  history(@Parent() purchase: Purchase) {
    return this.approvals.history(purchase.publicId);
  }
}
