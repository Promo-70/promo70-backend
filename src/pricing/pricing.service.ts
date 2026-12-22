import { Inject, Injectable } from '@nestjs/common';
import { notFoundError } from '../common/errors.js';
import { Prisma } from '../generated/prisma/client.js';
import { RateService } from './rate.service.js';
import {
  PRICING_REPOSITORY,
  type CustomerLists,
  type PricedProduct,
  type PricingRepository,
} from './pricing.repository.js';
import {
  inForce,
  type ListRecord,
  listPrice,
  listPriceDetail,
  quantity,
  type Quote,
  type QuoteRate,
  toQuote,
} from './pricing.rules.js';

/**
 * Price of a part in both currencies (GC-02). Applies the customer's price list, then converts with the
 * official rate in force. No cache: a new rate shows on the next query.
 */
@Injectable()
export class PricingService {
  constructor(
    @Inject(PRICING_REPOSITORY) private readonly repo: PricingRepository,
    private readonly rates: RateService,
  ) {}

  /** Price for a product (public id) and quantity. `userId` applies the list of the customer linked to that user. */
  async quote(
    productPublicId: string,
    qty: number | null | undefined,
    userId: bigint | null,
    at?: Date,
  ): Promise<Quote> {
    const amount = quantity(qty);
    const product = await this.repo.findProduct(productPublicId);
    if (!product) throw notFoundError();
    const [usd, rate] = await Promise.all([
      this.usdFor(product, amount, userId, at ?? new Date()),
      this.rateAt(at),
    ]);
    return toQuote(usd, rate);
  }

  /** USD price after the price list (steps 1-4 of the PriceList note). */
  private async usdFor(
    product: PricedProduct,
    qty: ReturnType<typeof quantity>,
    userId: bigint | null,
    now: Date,
  ) {
    const list = userId ? await this.customerList(userId, now) : null;
    if (!list)
      return listPrice({
        basePrice: product.priceUsd,
        list: null,
        rules: [],
        categoryIds: [],
        qty,
        productId: product.id,
      });
    const categoryIds = await this.repo.findCategoryPath(product.categoryId);
    const rules = await this.repo.findRules(list.id, product.id, categoryIds);
    return listPrice({
      basePrice: product.priceUsd,
      list,
      rules,
      categoryIds,
      qty,
      productId: product.id,
    });
  }

  /**
   * USD price of a product for a customer (partner) and quantity, with the list and rule applied, for
   * quotations (GC-04). Null when the product does not exist or is inactive.
   */
  async priceForCustomer(
    partnerId: bigint,
    productId: bigint,
    qty: Prisma.Decimal,
    now = new Date(),
  ): Promise<{ usd: Prisma.Decimal; priceListId: bigint | null; priceListRuleId: bigint | null } | null> {
    const product = await this.repo.findProductById(productId);
    if (!product) return null;
    const lists = await this.repo.findPartnerLists(partnerId);
    const list = pickList(lists, now);
    const categoryIds = list ? await this.repo.findCategoryPath(product.categoryId) : [];
    const rules = list ? await this.repo.findRules(list.id, product.id, categoryIds) : [];
    const { price, rule } = listPriceDetail({
      basePrice: product.priceUsd,
      list,
      rules,
      categoryIds,
      qty,
      productId: product.id,
    });
    return { usd: price, priceListId: list?.id ?? null, priceListRuleId: rule?.id ?? null };
  }

  /** The partner's own list, or else the list of its customer category; each only when active and in force. */
  private async customerList(
    userId: bigint,
    now: Date,
  ): Promise<ListRecord | null> {
    return pickList(await this.repo.findCustomerLists(userId), now);
  }

  private async rateAt(at?: Date): Promise<QuoteRate | null> {
    const rate = at ? await this.rates.at(at) : await this.rates.current();
    return (
      rate && {
        value: rate.rateValue.toString(),
        effectiveDate: rate.effectiveDate,
      }
    );
  }
}

/** The partner's own list, or else the list of its customer category; each only when active and in force. */
function pickList(lists: CustomerLists | null, now: Date): ListRecord | null {
  if (!lists) return null;
  if (inForce(lists.assigned, now)) return lists.assigned;
  return inForce(lists.byCategory, now) ? lists.byCategory : null;
}
