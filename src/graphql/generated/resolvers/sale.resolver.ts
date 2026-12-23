// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { Sale, Partner, User, POSSession, PaymentTerm, Currency, Rate, PriceList, StockReservation, StockPicking, SaleLine, Invoice, PaymentPartial, WarrantyClaim } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => Sale)
export class SaleResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("customer", () => Partner)
  customer(@Parent() parent: Sale) {
    return parent.customerId == null ? null : this.crud.findById("partner", parent.customerId);
  }

  @ResolveField("seller", () => User, { nullable: true })
  seller(@Parent() parent: Sale) {
    return parent.sellerId == null ? null : this.crud.findById("user", parent.sellerId);
  }

  @ResolveField("posSession", () => POSSession, { nullable: true })
  posSession(@Parent() parent: Sale) {
    return parent.posSessionId == null ? null : this.crud.findById("pOSSession", parent.posSessionId);
  }

  @ResolveField("paymentTerm", () => PaymentTerm, { nullable: true })
  paymentTerm(@Parent() parent: Sale) {
    return parent.paymentTermId == null ? null : this.crud.findById("paymentTerm", parent.paymentTermId);
  }

  @ResolveField("currency", () => Currency)
  currency(@Parent() parent: Sale) {
    return parent.currencyId == null ? null : this.crud.findById("currency", parent.currencyId);
  }

  @ResolveField("rate", () => Rate)
  rate(@Parent() parent: Sale) {
    return parent.rateId == null ? null : this.crud.findById("rate", parent.rateId);
  }

  @ResolveField("priceList", () => PriceList, { nullable: true })
  priceList(@Parent() parent: Sale) {
    return parent.priceListId == null ? null : this.crud.findById("priceList", parent.priceListId);
  }

  @ResolveField("creditOverrideByUser", () => User, { nullable: true })
  creditOverrideByUser(@Parent() parent: Sale) {
    return parent.creditOverrideBy == null ? null : this.crud.findById("user", parent.creditOverrideBy);
  }

  @ResolveField("cancelledByUser", () => User, { nullable: true })
  cancelledByUser(@Parent() parent: Sale) {
    return parent.cancelledBy == null ? null : this.crud.findById("user", parent.cancelledBy);
  }

  @ResolveField("sentByUser", () => User, { nullable: true })
  sentByUser(@Parent() parent: Sale) {
    return parent.sentBy == null ? null : this.crud.findById("user", parent.sentBy);
  }

  @ResolveField("deliveredByUser", () => User, { nullable: true })
  deliveredByUser(@Parent() parent: Sale) {
    return parent.deliveredBy == null ? null : this.crud.findById("user", parent.deliveredBy);
  }

  @ResolveField("stockReservations", () => [StockReservation])
  stockReservations(
    @Parent() parent: Sale,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockReservation", { where: { saleId: parent.id }, skip, take });
  }

  @ResolveField("stockPickings", () => [StockPicking])
  stockPickings(
    @Parent() parent: Sale,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { saleId: parent.id }, skip, take });
  }

  @ResolveField("saleLines", () => [SaleLine])
  saleLines(
    @Parent() parent: Sale,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("saleLine", { where: { saleId: parent.id }, skip, take });
  }

  @ResolveField("invoices", () => [Invoice])
  invoices(
    @Parent() parent: Sale,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoice", { where: { saleId: parent.id }, skip, take });
  }

  @ResolveField("paymentPartials", () => [PaymentPartial])
  paymentPartials(
    @Parent() parent: Sale,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("paymentPartial", { where: { saleId: parent.id }, skip, take });
  }

  @ResolveField("warrantyClaims", () => [WarrantyClaim])
  warrantyClaims(
    @Parent() parent: Sale,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("warrantyClaim", { where: { saleId: parent.id }, skip, take });
  }
}
