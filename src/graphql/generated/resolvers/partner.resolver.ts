// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { Partner, PriceList, PaymentTerm, User, ClientCar, RepositionRule, Purchase, Sale, Invoice, Payment, WarrantyClaim } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => Partner)
export class PartnerResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("priceList", () => PriceList, { nullable: true })
  priceList(@Parent() parent: Partner) {
    return parent.priceListId == null ? null : this.crud.findById("priceList", parent.priceListId);
  }

  @ResolveField("paymentTerm", () => PaymentTerm, { nullable: true })
  paymentTerm(@Parent() parent: Partner) {
    return parent.paymentTermId == null ? null : this.crud.findById("paymentTerm", parent.paymentTermId);
  }

  @ResolveField("users", () => [User])
  users(
    @Parent() parent: Partner,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("user", { where: { partnerId: parent.id }, skip, take });
  }

  @ResolveField("clientCars", () => [ClientCar])
  clientCars(
    @Parent() parent: Partner,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("clientCar", { where: { partnerId: parent.id }, skip, take });
  }

  @ResolveField("repositionRules", () => [RepositionRule])
  repositionRules(
    @Parent() parent: Partner,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("repositionRule", { where: { preferredSupplierId: parent.id }, skip, take });
  }

  @ResolveField("purchases", () => [Purchase])
  purchases(
    @Parent() parent: Partner,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("purchase", { where: { supplierId: parent.id }, skip, take });
  }

  @ResolveField("sales", () => [Sale])
  sales(
    @Parent() parent: Partner,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { customerId: parent.id }, skip, take });
  }

  @ResolveField("invoices", () => [Invoice])
  invoices(
    @Parent() parent: Partner,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoice", { where: { partnerId: parent.id }, skip, take });
  }

  @ResolveField("payments", () => [Payment])
  payments(
    @Parent() parent: Partner,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("payment", { where: { partnerId: parent.id }, skip, take });
  }

  @ResolveField("warrantyClaims", () => [WarrantyClaim])
  warrantyClaims(
    @Parent() parent: Partner,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("warrantyClaim", { where: { customerId: parent.id }, skip, take });
  }
}
