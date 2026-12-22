import type {
  CustomerLists,
  PricedProduct,
  PricingRepository,
} from '../pricing.repository.js';
import type { RuleRecord } from '../pricing.rules.js';

/** In-memory repository to test PricingService without a database. */
export class FakePricingRepository implements PricingRepository {
  products = new Map<string, PricedProduct>();
  customers = new Map<bigint, CustomerLists>();
  /** category id -> parent id */
  parents = new Map<bigint, bigint | null>();
  rules: Array<RuleRecord & { priceListId: bigint }> = [];

  findProduct(publicId: string) {
    return Promise.resolve(this.products.get(publicId) ?? null);
  }

  findProductById(id: bigint) {
    return Promise.resolve([...this.products.values()].find((p) => p.id === id) ?? null);
  }

  findCustomerLists(userId: bigint) {
    return Promise.resolve(this.customers.get(userId) ?? null);
  }

  /** Partner lists share the `customers` map, keyed by partner id. */
  findPartnerLists(partnerId: bigint) {
    return Promise.resolve(this.customers.get(partnerId) ?? null);
  }

  findCategoryPath(categoryId: bigint) {
    const path: bigint[] = [];
    for (
      let id: bigint | null | undefined = categoryId;
      id != null;
      id = this.parents.get(id)
    )
      path.push(id);
    return Promise.resolve(path);
  }

  findRules(listId: bigint, productId: bigint, categoryIds: bigint[]) {
    return Promise.resolve(
      this.rules
        .filter(
          (r) =>
            r.priceListId === listId &&
            (r.productId === productId ||
              (r.productCategoryId != null &&
                categoryIds.includes(r.productCategoryId))),
        )
        .map(({ priceListId: _, ...rule }) => rule),
    );
  }
}
