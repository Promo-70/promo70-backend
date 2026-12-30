// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { SaleLine, Sale, Product, PromotionLine, PriceListRule, Tax, StockReservation, StockMove, WarrantyClaim } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => SaleLine)
export class SaleLineResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("sale", () => Sale)
  sale(@Parent() parent: SaleLine) {
    return parent.saleId == null ? null : this.crud.findById("sale", parent.saleId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: SaleLine) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("promotionLine", () => PromotionLine, { nullable: true })
  promotionLine(@Parent() parent: SaleLine) {
    return parent.promotionLineId == null ? null : this.crud.findById("promotionLine", parent.promotionLineId);
  }

  @ResolveField("priceListRule", () => PriceListRule, { nullable: true })
  priceListRule(@Parent() parent: SaleLine) {
    return parent.priceListRuleId == null ? null : this.crud.findById("priceListRule", parent.priceListRuleId);
  }

  @ResolveField("tax", () => Tax, { nullable: true })
  tax(@Parent() parent: SaleLine) {
    return parent.taxId == null ? null : this.crud.findById("tax", parent.taxId);
  }

  @ResolveField("stockReservations", () => [StockReservation])
  stockReservations(
    @Parent() parent: SaleLine,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockReservation", { where: { saleLineId: parent.id }, skip, take });
  }

  @ResolveField("stockMoves", () => [StockMove])
  stockMoves(
    @Parent() parent: SaleLine,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMove", { where: { saleLineId: parent.id }, skip, take });
  }

  @ResolveField("warrantyClaims", () => [WarrantyClaim])
  warrantyClaims(
    @Parent() parent: SaleLine,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("warrantyClaim", { where: { saleLineId: parent.id }, skip, take });
  }
}
