// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { Product, ProductCategory, UnitMeasure, Tax, ManufacturerBrand, ProductAlternateCode, ProductEquivalence, ProductCompatibility, ControlQuery, AssistantQuery, Lot, StockQuant, StockReservation, RepositionRule, StockMove, StockInventoryCountLine, StockLayer, PurchaseLine, PriceListRule, PromotionLine, SaleLine, InvoiceLine, WarrantyClaim } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Public()
@Resolver(() => Product)
export class ProductResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("category", () => ProductCategory)
  category(@Parent() parent: Product) {
    return parent.categoryId == null ? null : this.crud.findById("productCategory", parent.categoryId);
  }

  @ResolveField("unitMeasure", () => UnitMeasure)
  unitMeasure(@Parent() parent: Product) {
    return parent.unitMeasureId == null ? null : this.crud.findById("unitMeasure", parent.unitMeasureId);
  }

  @ResolveField("tax", () => Tax, { nullable: true })
  tax(@Parent() parent: Product) {
    return parent.taxId == null ? null : this.crud.findById("tax", parent.taxId);
  }

  @ResolveField("manufacturerBrand", () => ManufacturerBrand)
  manufacturerBrand(@Parent() parent: Product) {
    return parent.manufacturerBrandId == null ? null : this.crud.findById("manufacturerBrand", parent.manufacturerBrandId);
  }

  @ResolveField("productAlternateCodes", () => [ProductAlternateCode])
  productAlternateCodes(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productAlternateCode", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("productEquivalencesAsProduct", () => [ProductEquivalence])
  productEquivalencesAsProduct(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productEquivalence", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("productEquivalencesAsEquivalentProduct", () => [ProductEquivalence])
  productEquivalencesAsEquivalentProduct(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productEquivalence", { where: { equivalentProductId: parent.id }, skip, take });
  }

  @ResolveField("productCompatibilities", () => [ProductCompatibility])
  productCompatibilities(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productCompatibility", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("controlQueries", () => [ControlQuery])
  controlQueries(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("controlQuery", { where: { expectedProductId: parent.id }, skip, take });
  }

  @ResolveField("assistantQueries", () => [AssistantQuery])
  assistantQueries(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("assistantQuery", { where: { chosenProductId: parent.id }, skip, take });
  }

  @ResolveField("lots", () => [Lot])
  lots(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("lot", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("stockQuants", () => [StockQuant])
  stockQuants(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockQuant", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("stockReservations", () => [StockReservation])
  stockReservations(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockReservation", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("repositionRules", () => [RepositionRule])
  repositionRules(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("repositionRule", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("stockMoves", () => [StockMove])
  stockMoves(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMove", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("stockInventoryCountLines", () => [StockInventoryCountLine])
  stockInventoryCountLines(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCountLine", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("stockLayers", () => [StockLayer])
  stockLayers(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockLayer", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("purchaseLines", () => [PurchaseLine])
  purchaseLines(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("purchaseLine", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("priceListRules", () => [PriceListRule])
  priceListRules(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("priceListRule", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("promotionLines", () => [PromotionLine])
  promotionLines(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("promotionLine", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("saleLines", () => [SaleLine])
  saleLines(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("saleLine", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("invoiceLines", () => [InvoiceLine])
  invoiceLines(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoiceLine", { where: { productId: parent.id }, skip, take });
  }

  @ResolveField("warrantyClaims", () => [WarrantyClaim])
  warrantyClaims(
    @Parent() parent: Product,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("warrantyClaim", { where: { productId: parent.id }, skip, take });
  }
}
