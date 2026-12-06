// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { CurrencyCreateInput, CurrencyUpdateInput, CurrencyWhereInput } from '../inputs.js';
import { Currency, Rate, PaymentMethod, Purchase, Sale, Payment, POSSessionLine } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Currency)
export class CurrencyResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Currency], { name: "currencies" })
  currencies(
    @Args('where', { type: () => CurrencyWhereInput, nullable: true }) where?: CurrencyWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("currency", { where, skip, take });
  }

  @Query(() => Int, { name: "currenciesCount" })
  currenciesCount(@Args('where', { type: () => CurrencyWhereInput, nullable: true }) where?: CurrencyWhereInput) {
    return this.crud.count("currency", where);
  }

  @Query(() => Currency, { name: "currency", nullable: true })
  currency(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("currency", id);
  }

  @Mutation(() => Currency, { name: "createCurrency" })
  createCurrency(@Args('data', { type: () => CurrencyCreateInput }) data: CurrencyCreateInput) {
    return this.crud.create("currency", data);
  }

  @Mutation(() => Currency, { name: "updateCurrency" })
  updateCurrency(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => CurrencyUpdateInput }) data: CurrencyUpdateInput,
  ) {
    return this.crud.update("currency", id, data, true);
  }

  @Mutation(() => Currency, { name: "deleteCurrency" })
  deleteCurrency(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("currency", id);
  }

  @ResolveField("ratesAsFromCurrency", () => [Rate])
  ratesAsFromCurrency(
    @Parent() parent: Currency,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("rate", { where: { fromCurrencyId: parent.id }, skip, take });
  }

  @ResolveField("ratesAsToCurrency", () => [Rate])
  ratesAsToCurrency(
    @Parent() parent: Currency,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("rate", { where: { toCurrencyId: parent.id }, skip, take });
  }

  @ResolveField("paymentMethods", () => [PaymentMethod])
  paymentMethods(
    @Parent() parent: Currency,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("paymentMethod", { where: { currencyId: parent.id }, skip, take });
  }

  @ResolveField("purchases", () => [Purchase])
  purchases(
    @Parent() parent: Currency,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("purchase", { where: { currencyId: parent.id }, skip, take });
  }

  @ResolveField("sales", () => [Sale])
  sales(
    @Parent() parent: Currency,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { currencyId: parent.id }, skip, take });
  }

  @ResolveField("payments", () => [Payment])
  payments(
    @Parent() parent: Currency,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("payment", { where: { currencyId: parent.id }, skip, take });
  }

  @ResolveField("posSessionLines", () => [POSSessionLine])
  posSessionLines(
    @Parent() parent: Currency,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("pOSSessionLine", { where: { currencyId: parent.id }, skip, take });
  }
}
