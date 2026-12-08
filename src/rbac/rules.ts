import { ANY_AUTHENTICATED, type RuleMap } from './rbac.types.js';

/**
 * Hand-written authorization rules for custom modules (auth, catalog, price-lists)
 * and field-level permissions. Coordinates follow GraphQL schema coordinates (`Type.field`).
 */
export const MANUAL_RULES: RuleMap = {
  // Auth
  'Query.me': ANY_AUTHENTICATED,

  // Catalog: categories
  'Query.productCategories': ['catalog.productCategory.read'],
  'Query.productCategoriesCount': ['catalog.productCategory.read'],
  'Query.productCategory': ['catalog.productCategory.read'],
  'Mutation.createProductCategory': ['catalog.productCategory.create'],
  'Mutation.updateProductCategory': ['catalog.productCategory.update'],
  'Mutation.deleteProductCategory': ['catalog.productCategory.delete'],

  // Catalog: products
  'Query.products': ['catalog.product.read'],
  'Query.productsCount': ['catalog.product.read'],
  'Query.product': ['catalog.product.read'],
  'Mutation.createProduct': ['catalog.product.create'],
  'Mutation.updateProduct': ['catalog.product.update'],
  'Mutation.deleteProduct': ['catalog.product.delete'],

  // Catalog: alternate codes
  'Query.productAlternateCodes': ['catalog.productAlternateCode.read'],
  'Mutation.createProductAlternateCode': ['catalog.productAlternateCode.create'],
  'Mutation.updateProductAlternateCode': ['catalog.productAlternateCode.update'],
  'Mutation.deleteProductAlternateCode': ['catalog.productAlternateCode.delete'],

  // Catalog: equivalences
  'Query.productEquivalences': ['catalog.productEquivalence.read'],
  'Mutation.createProductEquivalence': ['catalog.productEquivalence.create'],
  'Mutation.updateProductEquivalence': ['catalog.productEquivalence.update'],
  'Mutation.deleteProductEquivalence': ['catalog.productEquivalence.delete'],

  // Catalog: compatibilities
  'Query.productCompatibilities': ['catalog.productCompatibility.read'],
  'Mutation.createProductCompatibility': ['catalog.productCompatibility.create'],
  'Mutation.updateProductCompatibility': ['catalog.productCompatibility.update'],
  'Mutation.deleteProductCompatibility': ['catalog.productCompatibility.delete'],

  // Price lists
  'Query.priceLists': ['pricing.priceList.read'],
  'Query.priceListsCount': ['pricing.priceList.read'],
  'Query.priceList': ['pricing.priceList.read'],
  'Mutation.createPriceList': ['pricing.priceList.create'],
  'Mutation.updatePriceList': ['pricing.priceList.update'],
  'Mutation.deletePriceList': ['pricing.priceList.delete'],

  // Price list rules
  'Query.priceListRules': ['pricing.priceListRule.read'],
  'Query.priceListRule': ['pricing.priceListRule.read'],
  'Mutation.createPriceListRule': ['pricing.priceListRule.create'],
  'Mutation.updatePriceListRule': ['pricing.priceListRule.update'],
  'Mutation.deletePriceListRule': ['pricing.priceListRule.delete'],
};
