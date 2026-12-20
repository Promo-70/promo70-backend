import { Inject, Injectable } from '@nestjs/common';
import { notFoundError } from '../common/errors.js';
import { RateService } from './rate.service.js';
import {
  PRICING_REPOSITORY,
  type PricedProduct,
  type PricingRepository,
} from './pricing.repository.js';
import {
  inForce,
  type ListRecord,
  listPrice,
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

  /** The partner's own list, or else the list of its customer category; each only when active and in force. */
  private async customerList(
    userId: bigint,
    now: Date,
  ): Promise<ListRecord | null> {
    const lists = await this.repo.findCustomerLists(userId);
    if (!lists) return null;
    if (inForce(lists.assigned, now)) return lists.assigned;
    return inForce(lists.byCategory, now) ? lists.byCategory : null;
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
