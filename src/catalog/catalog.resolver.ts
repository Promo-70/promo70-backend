import { Args, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { AuthUser } from '../auth/auth.repository.js';
import { requireAuthor } from '../common/input.js';
import {
  ManufacturerBrand,
  Product,
  ProductAlternateCode,
  ProductCategory,
  ProductCompatibility,
  ProductEquivalence,
} from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { CatalogPolicy } from './catalog.policy.js';
import {
  ManufacturerBrandCreateInput,
  ManufacturerBrandFilter,
  ManufacturerBrandUpdateInput,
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
import { ManufacturerBrandService } from './manufacturer-brand.service.js';
import { ProductCategoryService } from './product-category.service.js';
import { ProductLinksService } from './product-links.service.js';
import { ProductService } from './product.service.js';

const ID = { type: () => BigIntScalar };
const SKIP = { type: () => Int, nullable: true };
const TAKE = { type: () => Int, nullable: true, description: 'Maximum 500; default 50' };

/**
 * Catalog administration: manufacturer brands, categories, products and their codes,
 * equivalences and compatibilities. Reads are open; writes require the `catalog.write` permission.
 */
@Resolver()
export class CatalogResolver {
  constructor(
    private readonly brands: ManufacturerBrandService,
    private readonly categories: ProductCategoryService,
    private readonly productService: ProductService,
    private readonly links: ProductLinksService,
  ) {}

  // ---------- manufacturer brands ----------

  @Public()
  @Query(() => [ManufacturerBrand], { description: 'Ordered by name' })
  manufacturerBrands(
    @Args('filter', { type: () => ManufacturerBrandFilter, nullable: true }) filter?: ManufacturerBrandFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.brands.list(filter ?? {}, skip, take);
  }

  @Public()
  @Query(() => Int)
  manufacturerBrandsCount(@Args('filter', { type: () => ManufacturerBrandFilter, nullable: true }) filter?: ManufacturerBrandFilter) {
    return this.brands.count(filter ?? {});
  }

  @Public()
  @Query(() => ManufacturerBrand, { nullable: true })
  manufacturerBrand(@Args('id', ID) id: bigint) {
    return this.brands.get(id);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ManufacturerBrand)
  createManufacturerBrand(@Args('data', { type: () => ManufacturerBrandCreateInput }) data: ManufacturerBrandCreateInput) {
    return this.brands.create(data);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ManufacturerBrand)
  updateManufacturerBrand(@Args('id', ID) id: bigint, @Args('data', { type: () => ManufacturerBrandUpdateInput }) data: ManufacturerBrandUpdateInput) {
    return this.brands.update(id, data);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ManufacturerBrand, { description: 'Fails while products reference it; deactivate it instead' })
  deleteManufacturerBrand(@Args('id', ID) id: bigint) {
    return this.brands.delete(id);
  }

  // ---------- categories ----------

  @Public()
  @Query(() => [ProductCategory], { description: 'Ordered by menu order and name' })
  productCategories(
    @Args('filter', { type: () => ProductCategoryFilter, nullable: true }) filter?: ProductCategoryFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.categories.list(filter ?? {}, skip, take);
  }

  @Public()
  @Query(() => Int)
  productCategoriesCount(@Args('filter', { type: () => ProductCategoryFilter, nullable: true }) filter?: ProductCategoryFilter) {
    return this.categories.count(filter ?? {});
  }

  @Public()
  @Query(() => ProductCategory, { nullable: true })
  productCategory(@Args('id', ID) id: bigint) {
    return this.categories.get(id);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductCategory)
  createProductCategory(@Args('data', { type: () => ProductCategoryCreateInput }) data: ProductCategoryCreateInput) {
    return this.categories.create(data);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductCategory, { description: 'Changing the parent keeps the slug unless a new one is sent' })
  updateProductCategory(@Args('id', ID) id: bigint, @Args('data', { type: () => ProductCategoryUpdateInput }) data: ProductCategoryUpdateInput) {
    return this.categories.update(id, data);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductCategory, {
    description: 'Fails while products or subcategories use it; deactivate it instead. Its price-list rules are deleted with it',
  })
  deleteProductCategory(@Args('id', ID) id: bigint) {
    return this.categories.delete(id);
  }

  // ---------- products ----------

  @Public()
  @Query(() => [Product], { description: 'Ordered by name' })
  products(
    @Args('filter', { type: () => ProductFilter, nullable: true }) filter?: ProductFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.productService.list(filter ?? {}, skip, take);
  }

  @Public()
  @Query(() => Int)
  productsCount(@Args('filter', { type: () => ProductFilter, nullable: true }) filter?: ProductFilter) {
    return this.productService.count(filter ?? {});
  }

  @Public()
  @Query(() => Product, { nullable: true })
  product(@Args('id', ID) id: bigint) {
    return this.productService.get(id);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => Product)
  createProduct(@Args('data', { type: () => ProductCreateInput }) data: ProductCreateInput) {
    return this.productService.create(data);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => Product)
  updateProduct(@Args('id', ID) id: bigint, @Args('data', { type: () => ProductUpdateInput }) data: ProductUpdateInput) {
    return this.productService.update(id, data);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => Product, { description: 'Fails once the product has stock, sales or other history; deactivate it instead' })
  deleteProduct(@Args('id', ID) id: bigint) {
    return this.productService.delete(id);
  }

  // ---------- alternate codes ----------

  @Public()
  @Query(() => [ProductAlternateCode])
  productAlternateCodes(@Args('productId', ID) productId: bigint) {
    return this.links.alternateCodes(productId);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductAlternateCode, { description: 'Requires catalog.write permission: records the author' })
  createProductAlternateCode(
    @Args('data', { type: () => ProductAlternateCodeCreateInput }) data: ProductAlternateCodeCreateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.links.createAlternateCode(data, requireAuthor(user));
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductAlternateCode)
  updateProductAlternateCode(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductAlternateCodeUpdateInput }) data: ProductAlternateCodeUpdateInput,
  ) {
    return this.links.updateAlternateCode(id, data);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductAlternateCode)
  deleteProductAlternateCode(@Args('id', ID) id: bigint) {
    return this.links.deleteAlternateCode(id);
  }

  // ---------- equivalences ----------

  @Public()
  @Query(() => [ProductEquivalence], { description: 'Equivalences where the product is on either side' })
  productEquivalences(@Args('productId', ID) productId: bigint) {
    return this.links.equivalences(productId);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductEquivalence, { description: 'Requires catalog.write permission: records the author' })
  createProductEquivalence(
    @Args('data', { type: () => ProductEquivalenceCreateInput }) data: ProductEquivalenceCreateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.links.createEquivalence(data, requireAuthor(user));
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductEquivalence)
  updateProductEquivalence(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductEquivalenceUpdateInput }) data: ProductEquivalenceUpdateInput,
  ) {
    return this.links.updateEquivalence(id, data);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductEquivalence)
  deleteProductEquivalence(@Args('id', ID) id: bigint) {
    return this.links.deleteEquivalence(id);
  }

  // ---------- compatibilities ----------

  @Public()
  @Query(() => [ProductCompatibility])
  productCompatibilities(@Args('productId', ID) productId: bigint, @Args('skip', SKIP) skip?: number, @Args('take', TAKE) take?: number) {
    return this.links.compatibilities(productId, skip, take);
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductCompatibility, { description: 'Requires catalog.write permission: records who verified it' })
  createProductCompatibility(
    @Args('data', { type: () => ProductCompatibilityCreateInput }) data: ProductCompatibilityCreateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.links.createCompatibility(data, requireAuthor(user));
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductCompatibility, { description: 'Requires catalog.write permission: the user becomes the verifier' })
  updateProductCompatibility(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductCompatibilityUpdateInput }) data: ProductCompatibilityUpdateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.links.updateCompatibility(id, data, requireAuthor(user));
  }

  @Can(CatalogPolicy, 'write')
  @Mutation(() => ProductCompatibility)
  deleteProductCompatibility(@Args('id', ID) id: bigint) {
    return this.links.deleteCompatibility(id);
  }
}
