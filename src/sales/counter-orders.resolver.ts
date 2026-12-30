import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { CreditOverrideInput } from '../credit/credit.types.js';
import { Invoice, Payment, Sale } from '../graphql/generated/models.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import { CounterOrdersService } from './counter-orders.service.js';
import { PRICE_LIST_OVERRIDE } from './quotes.service.js';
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
  constructor(
    private readonly service: CounterOrdersService,
    private readonly rbac: RbacService,
  ) {}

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
      "Builds a counter order draft on an open POS session, priced with the customer's default list (or priceListId, sales.priceList.override) and the official rate. Idempotent by publicId",
  })
  async createCounterOrder(
    @Args('input', { type: () => CreateCounterOrderInput })
    input: CreateCounterOrderInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    let canChoosePriceList = false;
    if (input.priceListId != null) {
      const granted = await this.rbac.getPermissionsForContext(
        ctx as object,
        user,
      );
      canChoosePriceList = hasAnyPermission(granted, [PRICE_LIST_OVERRIDE]);
    }
    return this.service.create(
      input,
      auditActor(user, ctx),
      canChoosePriceList,
    );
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
      'Confirms a counter order (paid in full, or on credit when isCredit = true with optional creditOverride): one stock-out from the POS warehouse and the FC receipt. Repeating it returns the order',
  })
  async confirmCounterOrder(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('isCredit', { type: () => Boolean, nullable: true })
    isCredit?: boolean | null,
    @Args('creditOverride', {
      type: () => CreditOverrideInput,
      nullable: true,
    })
    creditOverride?: CreditOverrideInput | null,
  ) {
    let canOverrideCredit = false;
    if (creditOverride) {
      const granted = await this.rbac.getPermissionsForContext(
        ctx as object,
        user,
      );
      canOverrideCredit = hasAnyPermission(granted, ['credit.limit.override']);
    }
    return this.service.confirm(publicId, auditActor(user, ctx), {
      isCredit,
      creditOverride,
      canOverrideCredit,
    });
  }
}
