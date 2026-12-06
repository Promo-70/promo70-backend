// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PartnerCreateInput, PartnerUpdateInput, PartnerWhereInput } from '../inputs.js';
import { Partner, PriceList, PaymentTerm, User, ClientCar, RepositionRule, Purchase, Sale, Invoice, Payment, WarrantyClaim } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Partner)
export class PartnerResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Partner], { name: "partners" })
  partners(
    @Args('where', { type: () => PartnerWhereInput, nullable: true }) where?: PartnerWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("partner", { where, skip, take });
  }

  @Query(() => Int, { name: "partnersCount" })
  partnersCount(@Args('where', { type: () => PartnerWhereInput, nullable: true }) where?: PartnerWhereInput) {
    return this.crud.count("partner", where);
  }

  @Query(() => Partner, { name: "partner", nullable: true })
  partner(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("partner", id);
  }

  @Mutation(() => Partner, { name: "createPartner" })
  createPartner(@Args('data', { type: () => PartnerCreateInput }) data: PartnerCreateInput) {
    return this.crud.create("partner", data);
  }

  @Mutation(() => Partner, { name: "updatePartner" })
  updatePartner(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PartnerUpdateInput }) data: PartnerUpdateInput,
  ) {
    return this.crud.update("partner", id, data, true);
  }

  @Mutation(() => Partner, { name: "deletePartner" })
  deletePartner(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("partner", id);
  }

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
