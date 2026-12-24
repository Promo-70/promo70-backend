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
import {
  InventoryCountStatus,
  PickingStatus,
  PickingType,
} from '../generated/prisma/enums.js';
import {
  StockInventoryCount,
  StockPicking,
} from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { CountingService } from './counting.service.js';
import {
  ApproveInventoryAdjustmentInput,
  PurchaseReceipt,
  RejectInventoryAdjustmentInput,
  SubmitInventoryCountInput,
  ReceiptPreviewLine,
  ReceivePurchaseInput,
  ReceiveReturnInput,
} from './inventory.types.js';
import { ReceivingService } from './receiving.service.js';

type GqlContext = Parameters<typeof auditActor>[1];

/** Receipts against purchase orders and warranty returns (SE-07); counts and adjustments (SE-08). */
@Resolver()
export class InventoryResolver {
  constructor(
    private readonly receiving: ReceivingService,
    private readonly counting: CountingService,
  ) {}

  @Query(() => [ReceiptPreviewLine], {
    description: 'What is still to be received on a purchase order',
  })
  purchaseReceiptPreview(
    @Args('purchasePublicId', { type: () => ID }) purchasePublicId: string,
  ) {
    return this.receiving.preview(purchasePublicId);
  }

  @Query(() => [StockPicking], { description: 'Stock documents, newest first' })
  stockPickings(
    @Args('type', { type: () => PickingType, nullable: true })
    type?: PickingType | null,
    @Args('status', { type: () => PickingStatus, nullable: true })
    status?: PickingStatus | null,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ) {
    return this.receiving.list({ type, status }, skip, take);
  }

  @Mutation(() => PurchaseReceipt, {
    description:
      'Receives goods of a purchase order and shows ordered against received',
  })
  receivePurchase(
    @Args('input', { type: () => ReceivePurchaseInput })
    input: ReceivePurchaseInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.receiving.receivePurchase(input, auditActor(user, ctx));
  }

  @Mutation(() => StockPicking, {
    description:
      'Receives goods returned under warranty, in custody or damaged. The claim moves UNDER_REVIEW -> IN_CUSTODY once every claimed unit is received (SC-02)',
  })
  receiveReturn(
    @Args('input', { type: () => ReceiveReturnInput })
    input: ReceiveReturnInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.receiving.receiveReturn(input, auditActor(user, ctx));
  }

  @Query(() => [StockInventoryCount], {
    description: 'Physical counts, newest first',
  })
  inventoryCounts(
    @Args('status', { type: () => InventoryCountStatus, nullable: true })
    status?: InventoryCountStatus | null,
    @Args('locationId', { type: () => BigIntScalar, nullable: true })
    locationId?: bigint | null,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ) {
    return this.counting.list({ status, locationId }, skip, take);
  }

  @Query(() => Int, { description: 'Number of counts matching the filter' })
  inventoryCountsCount(
    @Args('status', { type: () => InventoryCountStatus, nullable: true })
    status?: InventoryCountStatus | null,
    @Args('locationId', { type: () => BigIntScalar, nullable: true })
    locationId?: bigint | null,
  ) {
    return this.counting.count({ status, locationId });
  }

  @Query(() => StockInventoryCount, {
    description: 'One count with its lines (system, counted, difference)',
  })
  inventoryCount(@Args('publicId', { type: () => ID }) publicId: string) {
    return this.counting.one(publicId);
  }

  @Mutation(() => StockInventoryCount, {
    description:
      'Records a physical count: APPROVED when nothing differs, otherwise PENDING_APPROVAL for a supervisor',
  })
  submitInventoryCount(
    @Args('input', { type: () => SubmitInventoryCountInput })
    input: SubmitInventoryCountInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.counting.submit(input, auditActor(user, ctx));
  }

  @Mutation(() => StockInventoryCount, {
    description:
      'Approves the adjustment of a count: stock takes the counted quantities. Not by the counter',
  })
  approveInventoryAdjustment(
    @Args('input', { type: () => ApproveInventoryAdjustmentInput })
    input: ApproveInventoryAdjustmentInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.counting.approve(input, auditActor(user, ctx));
  }

  @Mutation(() => StockInventoryCount, {
    description: 'Rejects the adjustment of a count: stock does not change',
  })
  rejectInventoryAdjustment(
    @Args('input', { type: () => RejectInventoryAdjustmentInput })
    input: RejectInventoryAdjustmentInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.counting.reject(input, auditActor(user, ctx));
  }
}
