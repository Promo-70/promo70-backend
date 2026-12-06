// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { PriceListRule, User, PriceList, Product, ProductCategory, SaleLine } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Public()
@Resolver(() => PriceListRule)
export class PriceListRuleResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("createdByUser", () => User)
  createdByUser(@Parent() parent: PriceListRule) {
    return parent.createdBy == null ? null : this.crud.findById("user", parent.createdBy);
  }

  @ResolveField("priceList", () => PriceList)
  priceList(@Parent() parent: PriceListRule) {
    return parent.priceListId == null ? null : this.crud.findById("priceList", parent.priceListId);
  }

  @ResolveField("product", () => Product, { nullable: true })
  product(@Parent() parent: PriceListRule) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("productCategory", () => ProductCategory, { nullable: true })
  productCategory(@Parent() parent: PriceListRule) {
    return parent.productCategoryId == null ? null : this.crud.findById("productCategory", parent.productCategoryId);
  }

  @ResolveField("saleLines", () => [SaleLine])
  saleLines(
    @Parent() parent: PriceListRule,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("saleLine", { where: { priceListRuleId: parent.id }, skip, take });
  }
}
