import { CurrentUser } from '@nestjs/authentication';
import {
  Args,
  Context,
  ID,
  Int,
  Mutation,
  Query,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { PurchaseStatus } from '../generated/prisma/enums.js';
import { Partner, Purchase } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { PurchasingService } from './purchasing.service.js';
import {
  IssuePurchaseOrderInput,
  RepositionSuggestion,
  UpdateSupplierTermsInput,
} from './purchasing.types.js';

type GqlContext = Parameters<typeof auditActor>[1];

/** Reposition suggestions, suppliers and purchase orders (SE-05). */
@Resolver()
export class PurchasingResolver {
  constructor(private readonly purchasing: PurchasingService) {}

  @Query(() => [RepositionSuggestion], {
    description: 'Parts below their reorder point, by name',
  })
  repositionSuggestions(
    @Args('warehouseId', { type: () => BigIntScalar, nullable: true })
    warehouseId?: bigint | null,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ) {
    return this.purchasing.suggestions(warehouseId, skip, take);
  }

  @Query(() => [Purchase], { description: 'Newest first' })
  purchaseOrders(
    @Args('status', { type: () => PurchaseStatus, nullable: true })
    status?: PurchaseStatus | null,
    @Args('supplierId', { type: () => BigIntScalar, nullable: true })
    supplierId?: bigint | null,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ) {
    return this.purchasing.list({ status, supplierId }, skip, take);
  }

  @Query(() => Purchase, {
    description:
      'With purchaseLines (orderedQty and receivedQty) and its status',
  })
  purchaseOrder(@Args('publicId', { type: () => ID }) publicId: string) {
    return this.purchasing.find(publicId);
  }

  @Query(() => [Partner], {
    description: 'Active partners of type SUPPLIER or BOTH, by name',
  })
  suppliers(
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ) {
    return this.purchasing.suppliers(skip, take);
  }

  @Mutation(() => Purchase, {
    description: 'Creates the order as PENDING_APPROVAL; stock does not change',
  })
  issuePurchaseOrder(
    @Args('input', { type: () => IssuePurchaseOrderInput })
    input: IssuePurchaseOrderInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.purchasing.issue(input, auditActor(user, ctx));
  }

  @Mutation(() => Partner, {
    description: 'Lead time and purchase conditions of a supplier. Audited',
  })
  updateSupplierTerms(
    @Args('input', { type: () => UpdateSupplierTermsInput })
    input: UpdateSupplierTermsInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.purchasing.updateSupplierTerms(input, auditActor(user, ctx));
  }
}
