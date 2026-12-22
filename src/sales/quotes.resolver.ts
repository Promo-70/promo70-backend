import { CurrentUser } from '@nestjs/authentication';
import {
  Args,
  Context,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { Sale } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import { QuotesService, type QuoteCaller } from './quotes.service.js';
import { isExpired } from './sales.rules.js';
import { RequestQuoteInput } from './sales.types.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Quotations (GC-04). A customer works with their own (any signed-in user with a partner record);
 * staff need sales.quote.read to see all and sales.quote.create to quote or convert for a customer.
 * Rules live in `src/rbac/rules.ts`.
 */
@Resolver(() => Sale)
export class QuotesResolver {
  constructor(
    private readonly service: QuotesService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => [Sale], {
    description:
      'Quotations of the signed-in customer, newest first, expired ones included',
  })
  async myQuotes(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.mine(await this.caller(user, ctx), skip, take);
  }

  @Query(() => [Sale], { description: 'Every quotation, newest first (staff)' })
  quotes(
    @Args('customerId', { type: () => BigIntScalar, nullable: true })
    customerId?: bigint | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.list(customerId, skip, take);
  }

  @Query(() => Int)
  quotesCount(
    @Args('customerId', { type: () => BigIntScalar, nullable: true })
    customerId?: bigint | null,
  ) {
    return this.service.count(customerId);
  }

  @Query(() => Sale, {
    description:
      "A quotation (or the order it became). Someone else's answers NOT_FOUND",
  })
  async quote(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.find(publicId, await this.caller(user, ctx));
  }

  @Mutation(() => Sale, {
    description:
      "Prices with the customer's list and the official rate in force, frozen on the lines; valid QUOTE_VALIDITY_DAYS days. Reserves no stock. Idempotent by publicId",
  })
  async requestQuote(
    @Args('input', { type: () => RequestQuoteInput }) input: RequestQuoteInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.request(input, await this.caller(user, ctx));
  }

  @Mutation(() => Sale, {
    description:
      'A quotation in force becomes an order (CONFIRMED) with the quoted prices and rate. Expired: CONFLICT on validUntil with requote true',
  })
  async convertQuoteToOrder(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.convert(publicId, await this.caller(user, ctx));
  }

  @Mutation(() => Sale, {
    description:
      "A new quotation with the same customer and lines at today's prices and rate",
  })
  async requote(
    @Args('publicId', { type: () => String }) publicId: string,
    @Args('newPublicId', {
      type: () => String,
      nullable: true,
      description: 'UUIDv7 of the new quotation',
    })
    newPublicId: string | null,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.requote(
      publicId,
      newPublicId,
      await this.caller(user, ctx),
    );
  }

  @ResolveField(() => Boolean, {
    nullable: true,
    description:
      'For a quotation: whether its validity is over. Null for orders',
  })
  quoteExpired(@Parent() sale: Sale): boolean | null {
    return sale.status === 'QUOTATION'
      ? isExpired(sale.validUntil ?? null, new Date())
      : null;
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
