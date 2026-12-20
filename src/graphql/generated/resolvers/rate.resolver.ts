// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { Rate, Currency, User, Purchase, Sale, Invoice, Payment } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => Rate)
export class RateResolver {
  constructor(private readonly crud: CrudService) {}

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
