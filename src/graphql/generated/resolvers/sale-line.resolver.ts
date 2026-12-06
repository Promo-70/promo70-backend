// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { SaleLineCreateInput, SaleLineUpdateInput, SaleLineWhereInput } from '../inputs.js';
import { SaleLine, Sale, Product, PromotionLine, PriceListRule, StockReservation, StockMove, WarrantyClaim } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => SaleLine)
export class SaleLineResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [SaleLine], { name: "saleLines" })
  saleLines(
    @Args('where', { type: () => SaleLineWhereInput, nullable: true }) where?: SaleLineWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("saleLine", { where, skip, take });
  }

  @Query(() => Int, { name: "saleLinesCount" })
  saleLinesCount(@Args('where', { type: () => SaleLineWhereInput, nullable: true }) where?: SaleLineWhereInput) {
    return this.crud.count("saleLine", where);
  }

  @Query(() => SaleLine, { name: "saleLine", nullable: true })
  saleLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("saleLine", id);
  }

  @Mutation(() => SaleLine, { name: "createSaleLine" })
  createSaleLine(@Args('data', { type: () => SaleLineCreateInput }) data: SaleLineCreateInput) {
    return this.crud.create("saleLine", data);
  }

  @Mutation(() => SaleLine, { name: "updateSaleLine" })
  updateSaleLine(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => SaleLineUpdateInput }) data: SaleLineUpdateInput,
  ) {
    return this.crud.update("saleLine", id, data, false);
  }

  @Mutation(() => SaleLine, { name: "deleteSaleLine" })
  deleteSaleLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("saleLine", id);
  }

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
