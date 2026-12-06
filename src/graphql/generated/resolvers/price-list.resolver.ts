// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { PriceList, User, Partner, PriceListRule, Sale } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Public()
@Resolver(() => PriceList)
export class PriceListResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("createdByUser", () => User)
  createdByUser(@Parent() parent: PriceList) {
    return parent.createdBy == null ? null : this.crud.findById("user", parent.createdBy);
  }

  @ResolveField("partners", () => [Partner])
  partners(
    @Parent() parent: PriceList,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("partner", { where: { priceListId: parent.id }, skip, take });
  }

  @ResolveField("priceListRules", () => [PriceListRule])
  priceListRules(
    @Parent() parent: PriceList,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("priceListRule", { where: { priceListId: parent.id }, skip, take });
  }

  @ResolveField("sales", () => [Sale])
  sales(
    @Parent() parent: PriceList,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { priceListId: parent.id }, skip, take });
  }
}
