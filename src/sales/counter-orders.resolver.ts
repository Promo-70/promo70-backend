import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { Invoice, Payment, Sale } from '../graphql/generated/models.js';
import { CounterOrdersService } from './counter-orders.service.js';
import {
  CreateCounterOrderInput,
  RegisterOrderPaymentInput,
} from './sales.types.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Counter sales (GC-03): sales.order.read to see them, sales.order.create to build a draft,
 * sales.payment.create to collect payments and sales.order.confirm to confirm. Rules live in
 * `src/rbac/rules.ts`.
 */
@Resolver(() => Sale)
export class CounterOrdersResolver {
  constructor(private readonly service: CounterOrdersService) {}

  @Query(() => [Sale], {
    description:
      'Counter sales, newest first. QUOTATION is a draft not confirmed yet',
  })
  salesOrders(
    @Args('status', {
      type: () => String,
      nullable: true,
      description: 'QUOTATION (draft), CONFIRMED or CANCELLED; all by default',
    })
    status?: string | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.list(status, skip, take);
  }

  @Query(() => Sale, {
    description:
      'A counter sale with its frozen prices, amounts in both currencies and rate',
  })
  salesOrder(@Args('publicId', { type: () => String }) publicId: string) {
    return this.service.find(publicId);
  }

  @Query(() => [Payment], { description: 'Payments of a counter sale' })
  salesOrderPayments(
    @Args('publicId', { type: () => String }) publicId: string,
  ) {
    return this.service.payments(publicId);
  }

  @Query(() => [Invoice], {
    description: 'Receipts (FC) issued for a counter sale',
  })
  salesOrderInvoices(
    @Args('publicId', { type: () => String }) publicId: string,
  ) {
    return this.service.invoices(publicId);
  }

  @Mutation(() => Sale, {
    description:
      'Builds a counter order draft on an open POS session, priced with the customer list and the official rate. Idempotent by publicId',
  })
  createCounterOrder(
    @Args('input', { type: () => CreateCounterOrderInput })
    input: CreateCounterOrderInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.create(input, auditActor(user, ctx));
  }

  @Mutation(() => Payment, {
    description:
      'Collects a payment for a counter order draft, VERIFIED by the cashier, at the official rate of the day. Cannot exceed the total (VAL-001 on payments). Idempotent by publicId',
  })
  registerOrderPayment(
    @Args('input', { type: () => RegisterOrderPaymentInput })
    input: RegisterOrderPaymentInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.registerPayment(input, auditActor(user, ctx));
  }

  @Mutation(() => Sale, {
    description:
      'Confirms a counter order whose payments match its total: one stock-out from the POS warehouse and the FC receipt. Repeating it returns the order',
  })
  confirmCounterOrder(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.confirm(publicId, auditActor(user, ctx));
  }
}
