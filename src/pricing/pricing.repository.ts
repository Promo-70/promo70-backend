import type { CustomerListSet, RuleRecord } from './pricing.rules.js';

export const PRICING_REPOSITORY = Symbol('PRICING_REPOSITORY');

export interface PricedProduct {
  id: bigint;
  priceUsd: string;
  categoryId: bigint;
}

/** The partner's assigned list, its category's default list and the lists allowed for its category. */
export type CustomerLists = CustomerListSet;

/** Reads what the price algorithm needs. */
export interface PricingRepository {
  /** An active product by its public id, or null. */
  findProduct(publicId: string): Promise<PricedProduct | null>;
  /** An active product by its id, or null (GC-04 quotations). */
  findProductById(id: bigint): Promise<PricedProduct | null>;
  /** The lists of the partner linked to a user; null when the user is not a customer. */
  findCustomerLists(userId: bigint): Promise<CustomerLists | null>;
  /** The lists of a partner; null when it does not exist. */
  findPartnerLists(partnerId: bigint): Promise<CustomerLists | null>;
  /** The category and its ancestors, nearest first, in one query. */
  findCategoryPath(categoryId: bigint): Promise<bigint[]>;
  /** Rules of a list for the product or any of the categories. */
  findRules(
    listId: bigint,
    productId: bigint,
    categoryIds: bigint[],
  ): Promise<RuleRecord[]>;
}
