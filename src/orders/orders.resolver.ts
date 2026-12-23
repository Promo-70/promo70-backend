import { CurrentUser } from '@nestjs/authentication';
import {
  Args,
  Context,
  GraphQLISODateTime,
  Int,
  Mutation,
  Query,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { Payment, Sale } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import type { QuoteCaller } from '../sales/quotes.service.js';
import { VehicleSearchResult } from '../stock/stock.types.js';
import { CancellationService } from './cancellation.service.js';
import { FulfillmentService } from './fulfillment.service.js';
import { OrderDraftService } from './order-draft.service.js';
import { OrderStatusService } from './order-status.service.js';
import { OrdersService } from './orders.service.js';
import {
  OrderDraft,
  OrderDraftInput,
  OrderStatusView,
  PlaceOrderInput,
  PurchasedProduct,
  ReportPaymentInput,
} from './orders.types.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Online orders (GC-05), order building support (GC-06) and fulfillment (GC-07). A customer builds,
 * places and pays their own orders (any signed-in user with a partner record); staff need
 * orders.order.read to see all and orders.dispatch.* to dispatch them. Rules live in
 * `src/rbac/rules.ts`.
 */
@Resolver(() => Sale)
export class OrdersResolver {
  constructor(
    private readonly service: OrdersService,
    private readonly drafts: OrderDraftService,
    private readonly fulfillment: FulfillmentService,
    private readonly status: OrderStatusService,
    private readonly cancellation: CancellationService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => [OrderStatusView], {
    description:
      "The signed-in customer's orders, newest first, with status dates, lines and payments. No costs",
  })
  async myOrders(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('status', {
      type: () => String,
      nullable: true,
      description: 'RECEIVED, SENT, DELIVERED or CANCELLED; empty for all',
    })
    status?: string | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.status.mine(await this.caller(user, ctx), status, skip, take);
  }

  @Query(() => Int, { description: 'How many orders myOrders has' })
  async myOrdersCount(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('status', { type: () => String, nullable: true }) status?: string | null,
  ) {
    return this.status.count(await this.caller(user, ctx), status);
  }

  @Query(() => OrderStatusView, {
    description:
      "One of the signed-in customer's orders with its status timeline. Someone else's answers NOT_FOUND",
  })
  async myOrder(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.status.one(await this.caller(user, ctx), publicId);
  }

  @Query(() => [Sale], { description: 'Every order, newest first (staff)' })
  orders(
    @Args('customerId', { type: () => BigIntScalar, nullable: true })
    customerId?: bigint | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.list(customerId, skip, take);
  }

  @Query(() => Int)
  ordersCount(
    @Args('customerId', { type: () => BigIntScalar, nullable: true })
    customerId?: bigint | null,
  ) {
    return this.service.count(customerId);
  }

  @Query(() => Sale, {
    description: "An order. Someone else's answers NOT_FOUND",
  })
  async order(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.find(publicId, await this.caller(user, ctx));
  }

  @Query(() => [Payment], {
    description:
      'Payments reported for an order. REPORTED is pending verification: the order is not paid yet',
  })
  async orderPayments(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.payments(publicId, await this.caller(user, ctx));
  }

  @Mutation(() => Sale, {
    description:
      'Places an order and reserves its units for RESERVATION_TTL_MINUTES. Not enough stock: CONFLICT on lines.<i>.qty. Idempotent by publicId',
  })
  async placeOrder(
    @Args('input', { type: () => PlaceOrderInput }) input: PlaceOrderInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.place(input, await this.caller(user, ctx));
  }

  @Mutation(() => Sale, {
    description:
      'A quotation in force becomes an order (pickup) with the quoted prices and rate, and its units are reserved. Expired: CONFLICT on validUntil with requote true',
  })
  async convertQuoteToOrder(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.place(
      { quotePublicId: publicId },
      await this.caller(user, ctx),
    );
  }

  @Mutation(() => Payment, {
    description:
      'Reports a payment of an order with its receipt. It stays REPORTED: the order is not paid until finance verifies it. Idempotent by publicId',
  })
  async reportPayment(
    @Args('input', { type: () => ReportPaymentInput })
    input: ReportPaymentInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.reportPayment(input, await this.caller(user, ctx));
  }

  @Query(() => [PurchasedProduct], {
    description:
      'Products the signed-in customer bought before, most recent first. Prices are not kept: price them again with orderDraft',
  })
  async myPurchaseHistory(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.drafts.history(await this.caller(user, ctx), skip, take);
  }

  @Query(() => VehicleSearchResult, {
    description:
      "Parts that fit one of the customer's saved vehicles. Someone else's vehicle answers NOT_FOUND",
  })
  async myVehicleParts(
    @Args('clientCarPublicId', { type: () => String })
    clientCarPublicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('categoryId', { type: () => BigIntScalar, nullable: true })
    categoryId?: bigint | null,
    @Args('determinantValue', {
      type: () => String,
      nullable: true,
      description: 'Value from VariantRequired.options',
    })
    determinantValue?: string | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.drafts.vehicleParts(await this.caller(user, ctx), {
      clientCarPublicId,
      categoryId,
      determinantValue,
      skip,
      take,
    });
  }

  @Query(() => OrderDraft, {
    description:
      'Availability and prices (USD and VES) of the lines at the rate in force, before placing the order. Reserves nothing',
  })
  async orderDraft(
    @Args('input', { type: () => OrderDraftInput }) input: OrderDraftInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.drafts.draft(await this.caller(user, ctx), input.lines);
  }

  @Query(() => [Sale], {
    description:
      'Orders in a fulfillment status (RECEIVED by default), oldest first: the dispatch queue',
  })
  ordersToDispatch(
    @Args('status', {
      type: () => String,
      nullable: true,
      description: 'RECEIVED, SENT, DELIVERED or CANCELLED',
    })
    status?: string | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.fulfillment.toDispatch(status, skip, take);
  }

  @Mutation(() => Sale, {
    description:
      'RECEIVED to SENT. The payment must be verified (except credit) and the order leaves stock. Repeating it returns the order',
  })
  markOrderSent(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.fulfillment.markSent(publicId, auditActor(user, ctx));
  }

  @Mutation(() => Sale, {
    description:
      'SENT to DELIVERED (or RECEIVED to DELIVERED for a pickup) with the date the customer received it. A credit order gets its due date',
  })
  markOrderDelivered(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('receivedAt', {
      type: () => GraphQLISODateTime,
      nullable: true,
      description: 'Default now; not in the future nor before it was sent',
    })
    receivedAt?: Date | null,
  ) {
    return this.fulfillment.markDelivered(
      publicId,
      receivedAt,
      auditActor(user, ctx),
    );
  }

  @Mutation(() => OrderStatusView, {
    description:
      'The customer cancels their own order while no payment is verified: reservation released, reported payment rejected. A verified payment answers CONFLICT (ask the business to void it). Repeating it returns the cancelled order',
  })
  async cancelMyOrder(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    const caller = await this.caller(user, ctx);
    await this.cancellation.byCustomer(publicId, caller);
    return this.status.one(caller, publicId);
  }

  @Mutation(() => Sale, {
    description:
      'The business cancels an order not yet sent and without a verified payment, with a reason the customer sees in myOrder. Repeating it returns the cancelled order',
  })
  cancelOrderByBusiness(
    @Args('publicId', { type: () => String }) publicId: string,
    @Args('reason', { type: () => String, nullable: true }) reason: string | null,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.cancellation.byBusiness(publicId, reason, auditActor(user, ctx));
  }

  private async caller(user: AuthUser, ctx: GqlContext): Promise<QuoteCaller> {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user,
    );
    return {
      actor: auditActor(user, ctx),
      partnerId: user.partnerId ?? null,
      can: (permission) => hasAnyPermission(granted, [permission]),
    };
  }
}
