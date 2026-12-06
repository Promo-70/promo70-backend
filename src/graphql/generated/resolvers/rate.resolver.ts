// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { RateCreateInput, RateUpdateInput, RateWhereInput } from '../inputs.js';
import { Rate, Currency, User, Purchase, Sale, Invoice, Payment } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Rate)
export class RateResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Rate], { name: "rates" })
  rates(
    @Args('where', { type: () => RateWhereInput, nullable: true }) where?: RateWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("rate", { where, skip, take });
  }

  @Query(() => Int, { name: "ratesCount" })
  ratesCount(@Args('where', { type: () => RateWhereInput, nullable: true }) where?: RateWhereInput) {
    return this.crud.count("rate", where);
  }

  @Query(() => Rate, { name: "rate", nullable: true })
  rate(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("rate", id);
  }

  @Mutation(() => Rate, { name: "createRate" })
  createRate(@Args('data', { type: () => RateCreateInput }) data: RateCreateInput) {
    return this.crud.create("rate", data);
  }

  @Mutation(() => Rate, { name: "updateRate" })
  updateRate(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => RateUpdateInput }) data: RateUpdateInput,
  ) {
    return this.crud.update("rate", id, data, false);
  }

  @Mutation(() => Rate, { name: "deleteRate" })
  deleteRate(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("rate", id);
  }

  @ResolveField("fromCurrency", () => Currency)
  fromCurrency(@Parent() parent: Rate) {
    return parent.fromCurrencyId == null ? null : this.crud.findById("currency", parent.fromCurrencyId);
  }

  @ResolveField("toCurrency", () => Currency)
  toCurrency(@Parent() parent: Rate) {
    return parent.toCurrencyId == null ? null : this.crud.findById("currency", parent.toCurrencyId);
  }

  @ResolveField("registeredByUser", () => User)
  registeredByUser(@Parent() parent: Rate) {
    return parent.registeredBy == null ? null : this.crud.findById("user", parent.registeredBy);
  }

  @ResolveField("purchases", () => [Purchase])
  purchases(
    @Parent() parent: Rate,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("purchase", { where: { rateId: parent.id }, skip, take });
  }

  @ResolveField("sales", () => [Sale])
  sales(
    @Parent() parent: Rate,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { rateId: parent.id }, skip, take });
  }

  @ResolveField("invoices", () => [Invoice])
  invoices(
    @Parent() parent: Rate,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoice", { where: { rateId: parent.id }, skip, take });
  }

  @ResolveField("payments", () => [Payment])
  payments(
    @Parent() parent: Rate,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("payment", { where: { rateId: parent.id }, skip, take });
  }
}
