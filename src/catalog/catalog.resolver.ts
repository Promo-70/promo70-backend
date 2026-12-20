import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import {
  Product,
  ProductAlternateCode,
  ProductCategory,
  ProductCompatibility,
  ProductEquivalence,
} from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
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
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Catalog administration: categories, products and their codes, equivalences and
 * compatibilities. Access rules live in `src/rbac/rules.ts`. Every mutation needs a signed-in
 * user: the change is written to the audit log with who made it (UNAUTHENTICATED otherwise).
 */
@Resolver()
export class CatalogResolver {
  constructor(
    private readonly categories: ProductCategoryService,
    private readonly productService: ProductService,
    private readonly links: ProductLinksService,
    private readonly rbac: RbacService,
  ) {}

  // ---------- categories ----------

  @Query(() => [ProductCategory], {
    description: 'Ordered by menu order and name',
  })
  productCategories(
    @Args('filter', { type: () => ProductCategoryFilter, nullable: true })
    filter?: ProductCategoryFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.categories.list(filter ?? {}, skip, take);
  }

  @Query(() => Int)
  productCategoriesCount(
    @Args('filter', { type: () => ProductCategoryFilter, nullable: true })
    filter?: ProductCategoryFilter,
  ) {
    return this.categories.count(filter ?? {});
  }

  @Query(() => ProductCategory, { nullable: true })
  productCategory(@Args('id', ID) id: bigint) {
    return this.categories.get(id);
  }

  @Mutation(() => ProductCategory)
  createProductCategory(
    @Args('data', { type: () => ProductCategoryCreateInput })
    data: ProductCategoryCreateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.categories.create(data, auditActor(user, ctx));
  }

  @Mutation(() => ProductCategory, {
    description:
      'Changing the parent keeps the slug unless a new one is sent. Changing warrantyCoverageDays needs security.systemParameter.update',
  })
  async updateProductCategory(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductCategoryUpdateInput })
    data: ProductCategoryUpdateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user!,
    );
    return this.categories.update(
      id,
      data,
      auditActor(user, ctx),
      hasAnyPermission(granted, ['security.systemParameter.update']),
    );
  }

  @Mutation(() => ProductCategory, {
    description:
      'Fails while products or subcategories use it; deactivate it instead. Its price-list rules are deleted with it',
  })
  deleteProductCategory(
    @Args('id', ID) id: bigint,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.categories.delete(id, auditActor(user, ctx));
  }

  // ---------- products ----------

  @Query(() => [Product], { description: 'Ordered by name' })
  products(
    @Args('filter', { type: () => ProductFilter, nullable: true })
    filter?: ProductFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.productService.list(filter ?? {}, skip, take);
  }

  @Query(() => Int)
  productsCount(
    @Args('filter', { type: () => ProductFilter, nullable: true })
    filter?: ProductFilter,
  ) {
    return this.productService.count(filter ?? {});
  }

  @Query(() => Product, { nullable: true })
  product(@Args('id', ID) id: bigint) {
    return this.productService.get(id);
  }

  @Mutation(() => Product)
  createProduct(
    @Args('data', { type: () => ProductCreateInput }) data: ProductCreateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.productService.create(data, auditActor(user, ctx));
  }

  @Mutation(() => Product, {
    description:
      'Changing priceUsd needs pricing.price.update and costUsd pricing.cost.update (FORBIDDEN otherwise)',
  })
  async updateProduct(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductUpdateInput }) data: ProductUpdateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    const actor = auditActor(user, ctx);
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user!,
    );
    return this.productService.update(id, data, actor, {
      price: hasAnyPermission(granted, ['pricing.price.update']),
      cost: hasAnyPermission(granted, ['pricing.cost.update']),
    });
  }

  @Mutation(() => Product, {
    description:
      'Fails once the product has stock, sales or other history; deactivate it instead',
  })
  deleteProduct(
    @Args('id', ID) id: bigint,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.productService.delete(id, auditActor(user, ctx));
  }

  // ---------- alternate codes ----------

  @Query(() => [ProductAlternateCode])
  productAlternateCodes(@Args('productId', ID) productId: bigint) {
    return this.links.alternateCodes(productId);
  }

  @Mutation(() => ProductAlternateCode, { description: 'Records the author' })
  createProductAlternateCode(
    @Args('data', { type: () => ProductAlternateCodeCreateInput })
    data: ProductAlternateCodeCreateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.links.createAlternateCode(data, auditActor(user, ctx));
  }

  @Mutation(() => ProductAlternateCode)
  updateProductAlternateCode(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductAlternateCodeUpdateInput })
    data: ProductAlternateCodeUpdateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.links.updateAlternateCode(id, data, auditActor(user, ctx));
  }

  @Mutation(() => ProductAlternateCode)
  deleteProductAlternateCode(
    @Args('id', ID) id: bigint,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.links.deleteAlternateCode(id, auditActor(user, ctx));
  }

  // ---------- equivalences ----------

  @Query(() => [ProductEquivalence], {
    description: 'Equivalences where the product is on either side',
  })
  productEquivalences(@Args('productId', ID) productId: bigint) {
    return this.links.equivalences(productId);
  }

  @Mutation(() => ProductEquivalence, { description: 'Records the author' })
  createProductEquivalence(
    @Args('data', { type: () => ProductEquivalenceCreateInput })
    data: ProductEquivalenceCreateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.links.createEquivalence(data, auditActor(user, ctx));
  }

  @Mutation(() => ProductEquivalence)
  updateProductEquivalence(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductEquivalenceUpdateInput })
    data: ProductEquivalenceUpdateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.links.updateEquivalence(id, data, auditActor(user, ctx));
  }

  @Mutation(() => ProductEquivalence)
  deleteProductEquivalence(
    @Args('id', ID) id: bigint,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.links.deleteEquivalence(id, auditActor(user, ctx));
  }

  // ---------- compatibilities ----------

  @Query(() => [ProductCompatibility])
  productCompatibilities(
    @Args('productId', ID) productId: bigint,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.links.compatibilities(productId, skip, take);
  }

  @Mutation(() => ProductCompatibility, {
    description: 'Records who verified it',
  })
  createProductCompatibility(
    @Args('data', { type: () => ProductCompatibilityCreateInput })
    data: ProductCompatibilityCreateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.links.createCompatibility(data, auditActor(user, ctx));
  }

  @Mutation(() => ProductCompatibility, {
    description: 'The user becomes the verifier',
  })
  updateProductCompatibility(
    @Args('id', ID) id: bigint,
    @Args('data', { type: () => ProductCompatibilityUpdateInput })
    data: ProductCompatibilityUpdateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.links.updateCompatibility(id, data, auditActor(user, ctx));
  }

  @Mutation(() => ProductCompatibility)
  deleteProductCompatibility(
    @Args('id', ID) id: bigint,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.links.deleteCompatibility(id, auditActor(user, ctx));
  }
}
