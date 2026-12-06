// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { ProductCategory, Product, ControlQuery, PriceListRule } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Public()
@Resolver(() => ProductCategory)
export class ProductCategoryResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("parent", () => ProductCategory, { nullable: true })
  parent(@Parent() parent: ProductCategory) {
    return parent.parentId == null ? null : this.crud.findById("productCategory", parent.parentId);
  }

  @ResolveField("productCategoriesAsParent", () => [ProductCategory])
  productCategoriesAsParent(
    @Parent() parent: ProductCategory,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productCategory", { where: { parentId: parent.id }, skip, take });
  }

  @ResolveField("products", () => [Product])
  products(
    @Parent() parent: ProductCategory,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("product", { where: { categoryId: parent.id }, skip, take });
  }

  @ResolveField("controlQueries", () => [ControlQuery])
  controlQueries(
    @Parent() parent: ProductCategory,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("controlQuery", { where: { categoryId: parent.id }, skip, take });
  }

  @ResolveField("priceListRules", () => [PriceListRule])
  priceListRules(
    @Parent() parent: ProductCategory,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("priceListRule", { where: { productCategoryId: parent.id }, skip, take });
  }
}
