import { Args, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/auth.repository.js';
import { requireAuthor } from '../common/input.js';
import {
  Product,
  ProductAlternateCode,
  ProductCategory,
  ProductCompatibility,
  ProductEquivalence,
} from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import {
  ProductAlternateCodeCreateInput,
  ProductAlternateCodeUpdateInput,
  ProductCategoryCreateInput,
  ProductCategoryFilter,
  ProductCategoryUpdateInput,
  ProductCompatibilityCreateInput,
  ProductCompatibilityUpdateInput,
  ProductCreateInput,
  ProductEquivalenceCreateInput,
  ProductEquivalenceUpdateInput,
  ProductFilter,
  ProductUpdateInput,
} from './catalog.types.js';
import { ProductCategoryService } from './product-category.service.js';
import { ProductLinksService } from './product-links.service.js';
import { ProductService } from './product.service.js';

const ID = { type: () => BigIntScalar };
const SKIP = { type: () => Int, nullable: true };
const TAKE = { type: () => Int, nullable: true, description: 'Maximum 500; default 50' };

/**
 * Catalog administration: categories, products and their codes, equivalences and
 * compatibilities. Open without sign-in until role permissions exist; operations
 * that record their author (alternate codes, equivalences, compatibilities) need a
 * bearer token, since those columns must name a real user.
 */
@Authenticate({ optional: true })
@Resolver()
export class CatalogResolver {
  constructor(
    private readonly categories: ProductCategoryService,
    private readonly productService: ProductService,
    private readonly links: ProductLinksService,
  ) {}

  // ---------- categories ----------

  @Query(() => [ProductCategory], { description: 'Ordered by menu order and name' })
  productCategories(
    @Args('filter', { type: () => ProductCategoryFilter, nullable: true }) filter?: ProductCategoryFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.categories.list(filter ?? {}, skip, take);
  }

  @Query(() => Int)
  productCategoriesCount(@Args('filter', { type: () => ProductCategoryFilter, nullable: true }) filter?: ProductCategoryFilter) {
    return this.categories.count(filter ?? {});
  }

  @Query(() => ProductCategory, { nullable: true })
  productCategory(@Args('id', ID) id: bigint) {
    return this.categories.get(id);
  }

  @Mutation(() => ProductCategory)
  createProductCategory(@Args('data', { type: () => ProductCategoryCreateInput }) data: ProductCategoryCreateInput) {
    return this.categories.create(data);
  }

  @Mutation(() => ProductCategory, { description: 'Changing the parent keeps the slug unless a new one is sent' })
  updateProductCategory(@Args('id', ID) id: bigint, @Args('data', { type: () => ProductCategoryUpdateInput }) data: ProductCategoryUpdateInput) {
    return this.categories.update(id, data);
  }

  @Mutation(() => ProductCategory, {
    description: 'Fails while products or subcategories use it; deactivate it instead. Its price-list rules are deleted with it',
  })
  deleteProductCategory(@Args('id', ID) id: bigint) {
    return this.categories.delete(id);
  }

  // ---------- products ----------

  @Query(() => [Product], { description: 'Ordered by name' })
  products(
    @Args('filter', { type: () => ProductFilter, nullable: true }) filter?: ProductFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.productService.list(filter ?? {}, skip, take);
  }

  @Query(() => Int)
  productsCount(@Args('filter', { type: () => ProductFilter, nullable: true }) filter?: ProductFilter) {
    return this.productService.count(filter ?? {});
  }

  @Query(() => Product, { nullable: true })
  product(@Args('id', ID) id: bigint) {
    return this.productService.get(id);
  }

  @Mutation(() => Product)
  createProduct(@Args('data', { type: () => ProductCreateInput }) data: ProductCreateInput) {
    return this.productService.create(data);
  }

  @Mutation(() => Product)
  updateProduct(@Args('id', ID) id: bigint, @Args('data', { type: () => ProductUpdateInput }) data: ProductUpdateInput) {
    return this.productService.update(id, data);
  }

  @Mutation(() => Product, { description: 'Fails once the product has stock, sales or other history; deactivate it instead' })
  deleteProduct(@Args('id', ID) id: bigint) {
    return this.productService.delete(id);
  }

  // ---------- alternate codes ----------

  @Query(() => [ProductAlternateCode])
  productAlternateCodes(@Args('productId', ID) productId: bigint) {
    return this.links.alternateCodes(productId);
  }

  @Mutation(() => ProductAlternateCode, { description: 'Requires a bearer token: records the author' })
  createProductAlternateCode(
    @Args('data', { type: () => ProductAlternateCodeCreateInput }) data: ProductAlternateCodeCreateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.links.createAlternateCode(data, requireAuthor(user));
  }

  @Mutation(() => ProductAlternateCode)
  updateProductAlternateCode(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductAlternateCodeUpdateInput }) data: ProductAlternateCodeUpdateInput,
  ) {
    return this.links.updateAlternateCode(id, data);
  }

  @Mutation(() => ProductAlternateCode)
  deleteProductAlternateCode(@Args('id', ID) id: bigint) {
    return this.links.deleteAlternateCode(id);
  }

  // ---------- equivalences ----------

  @Query(() => [ProductEquivalence], { description: 'Equivalences where the product is on either side' })
  productEquivalences(@Args('productId', ID) productId: bigint) {
    return this.links.equivalences(productId);
  }

  @Mutation(() => ProductEquivalence, { description: 'Requires a bearer token: records the author' })
  createProductEquivalence(
    @Args('data', { type: () => ProductEquivalenceCreateInput }) data: ProductEquivalenceCreateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.links.createEquivalence(data, requireAuthor(user));
  }

  @Mutation(() => ProductEquivalence)
  updateProductEquivalence(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductEquivalenceUpdateInput }) data: ProductEquivalenceUpdateInput,
  ) {
    return this.links.updateEquivalence(id, data);
  }

  @Mutation(() => ProductEquivalence)
  deleteProductEquivalence(@Args('id', ID) id: bigint) {
    return this.links.deleteEquivalence(id);
  }

  // ---------- compatibilities ----------

  @Query(() => [ProductCompatibility])
  productCompatibilities(@Args('productId', ID) productId: bigint, @Args('skip', SKIP) skip?: number, @Args('take', TAKE) take?: number) {
    return this.links.compatibilities(productId, skip, take);
  }

  @Mutation(() => ProductCompatibility, { description: 'Requires a bearer token: records who verified it' })
  createProductCompatibility(
    @Args('data', { type: () => ProductCompatibilityCreateInput }) data: ProductCompatibilityCreateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.links.createCompatibility(data, requireAuthor(user));
  }

  @Mutation(() => ProductCompatibility, { description: 'Requires a bearer token: the user becomes the verifier' })
  updateProductCompatibility(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductCompatibilityUpdateInput }) data: ProductCompatibilityUpdateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.links.updateCompatibility(id, data, requireAuthor(user));
  }

  @Mutation(() => ProductCompatibility)
  deleteProductCompatibility(@Args('id', ID) id: bigint) {
    return this.links.deleteCompatibility(id);
  }
}
