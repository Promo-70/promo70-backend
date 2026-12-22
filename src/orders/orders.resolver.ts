import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { Payment, Sale } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import type { QuoteCaller } from '../sales/quotes.service.js';
import { OrdersService } from './orders.service.js';
import { PlaceOrderInput, ReportPaymentInput } from './orders.types.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Online orders (GC-05). A customer places and pays their own orders (any signed-in user with a
 * partner record); staff need orders.order.read to see all. Rules live in `src/rbac/rules.ts`.
 */
@Resolver(() => Sale)
export class OrdersResolver {
  constructor(
    private readonly service: OrdersService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => [Sale], {
    description: 'Orders of the signed-in customer, newest first',
  })
  async myOrders(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.mine(await this.caller(user, ctx), skip, take);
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
