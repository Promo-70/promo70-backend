import { Inject, Injectable } from '@nestjs/common';
import { notFoundError } from '../common/errors.js';
import { validationError } from '../common/validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import { RateService } from './rate.service.js';
import {
  PRICING_REPOSITORY,
  type PricedProduct,
  type PricingRepository,
  type ProductTax,
} from './pricing.repository.js';
import {
  compatibleLists,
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
   * USD price of a product for a customer (partner) and quantity, with the customer's default list
   * (GC-02). Null when the product does not exist or is inactive.
   */
  async priceForCustomer(
    partnerId: bigint,
    productId: bigint,
    qty: Prisma.Decimal,
    now = new Date(),
  ) {
    const { list } = await this.customerPriceList(partnerId, now);
    return this.priceWithList(list, productId, qty);
  }

  /**
   * The lists a customer may be priced with, active and in force, default first: their assigned list,
   * their category's default list, then the lists allowed for their category by code. Empty when
   * the partner does not exist or no list applies (base prices).
   */
  async compatibleLists(
    partnerId: bigint,
    now = new Date(),
  ): Promise<ListRecord[]> {
    return compatibleLists(await this.repo.findPartnerLists(partnerId), now);
  }

  /**
   * The list a sale for this customer is priced with. Without `requested`, the default one (null =
   * base prices). With it, that list, which must be compatible with the customer (VAL-001 INVALID on
   * priceListId otherwise); the caller checks the permission to choose it.
   */
  async customerPriceList(
    partnerId: bigint,
    now = new Date(),
    requested?: bigint | null,
  ): Promise<{ list: ListRecord | null; defaultList: ListRecord | null }> {
    const lists = await this.compatibleLists(partnerId, now);
    const defaultList = lists[0] ?? null;
    if (requested == null) return { list: defaultList, defaultList };
    const list = lists.find((l) => l.id === requested);
    if (!list) throw validationError('priceListId', 'INVALID');
    return { list, defaultList };
  }

  /**
   * USD price of a product and quantity with a given list (null = base price), and the rule it
   * applied, for quotations and orders. Null when the product does not exist or is inactive.
   */
  async priceWithList(
    list: ListRecord | null,
    productId: bigint,
    qty: Prisma.Decimal,
  ): Promise<{
    usd: Prisma.Decimal;
    priceListId: bigint | null;
    priceListRuleId: bigint | null;
    /** The product's active tax, added on top of `usd` (v2.8); null = exempt. */
    tax: ProductTax | null;
  } | null> {
    const product = await this.repo.findProductById(productId);
    if (!product) return null;
    const categoryIds = list
      ? await this.repo.findCategoryPath(product.categoryId)
      : [];
    const rules = list
      ? await this.repo.findRules(list.id, product.id, categoryIds)
      : [];
    const { price, rule } = listPriceDetail({
      basePrice: product.priceUsd,
      list,
      rules,
      categoryIds,
      qty,
      productId: product.id,
    });
    return {
      tax: product.tax ?? null,
      usd: price,
      priceListId: list?.id ?? null,
      priceListRuleId: rule?.id ?? null,
    };
  }

  /** The default list of the customer linked to a user (see compatibleLists). */
  private async customerList(
    userId: bigint,
    now: Date,
  ): Promise<ListRecord | null> {
    return (
      compatibleLists(await this.repo.findCustomerLists(userId), now)[0] ?? null
    );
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
