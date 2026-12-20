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
import { PickingStatus, PickingType } from '../generated/prisma/enums.js';
import { StockPicking } from '../graphql/generated/models.js';
import {
  PurchaseReceipt,
  ReceiptPreviewLine,
  ReceivePurchaseInput,
  ReceiveReturnInput,
} from './inventory.types.js';
import { ReceivingService } from './receiving.service.js';

type GqlContext = Parameters<typeof auditActor>[1];

/** Receipts against purchase orders and warranty returns (SE-07). */
@Resolver()
export class InventoryResolver {
  constructor(private readonly receiving: ReceivingService) {}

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
      'Receives goods returned under warranty, in custody or damaged',
  })
  receiveReturn(
    @Args('input', { type: () => ReceiveReturnInput })
    input: ReceiveReturnInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.receiving.receiveReturn(input, auditActor(user, ctx));
  }
}
