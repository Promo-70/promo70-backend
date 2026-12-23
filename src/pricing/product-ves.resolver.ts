import { Context, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { Product } from '../graphql/generated/models.js';
import { DecimalScalar } from '../graphql/scalars.js';
import type { Prisma } from '../generated/prisma/client.js';
import { usdToVes } from './pricing.rules.js';
import { RateService } from './rate.service.js';

type Rate = Awaited<ReturnType<RateService['current']>>;
type ProductAmounts = {
  priceUsd: Prisma.Decimal | string;
  costUsd?: Prisma.Decimal | string | null;
};
type RequestContext = { req?: object } | undefined;

/**
 * Bolívar amounts of a product, converted with the rate in force when asked (GC-02). Nothing is stored:
 * a new rate changes them at once. Null while no rate is registered. `costVes` needs pricing.cost.read,
 * like `costUsd` (src/rbac/rules.ts).
 */
@Resolver(() => Product)
export class ProductVesResolver {
  /** The rate is read once per request, not once per product. */
  private readonly perRequest = new WeakMap<object, Promise<Rate>>();

  constructor(private readonly rates: RateService) {}

  @ResolveField('priceVes', () => DecimalScalar, {
    nullable: true,
    description:
      'List price in VES: priceUsd × the rate in force now, 2 decimals. Null without a rate',
  })
  async priceVes(
    @Parent() product: ProductAmounts,
    @Context() ctx: RequestContext,
  ): Promise<string | null> {
    const rate = await this.rate(ctx);
    return rate ? usdToVes(product.priceUsd, rate.rateValue) : null;
  }

  @ResolveField('costVes', () => DecimalScalar, {
    nullable: true,
    description:
      'Cost in VES: costUsd × the rate in force now, 2 decimals. Needs pricing.cost.read; null without a rate',
  })
  async costVes(
    @Parent() product: ProductAmounts,
    @Context() ctx: RequestContext,
  ): Promise<string | null> {
    if (product.costUsd == null) return null;
    const rate = await this.rate(ctx);
    return rate ? usdToVes(product.costUsd, rate.rateValue) : null;
  }

  private rate(ctx: RequestContext): Promise<Rate> {
    const req = ctx?.req;
    if (!req) return this.rates.current();
    let rate = this.perRequest.get(req);
    if (!rate) {
      rate = this.rates.current();
      this.perRequest.set(req, rate);
    }
    return rate;
  }
}
