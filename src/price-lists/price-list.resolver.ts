import { Args, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { Authenticate, CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/auth.repository.js';
import { requireAuthor } from '../common/input.js';
import { PriceList, PriceListRule } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { PriceListService } from './price-list.service.js';
import {
  PriceListCreateInput,
  PriceListFilter,
  PriceListRuleCreateInput,
  PriceListRuleFilter,
  PriceListRuleUpdateInput,
  PriceListUpdateInput,
} from './price-list.types.js';

const ID = { type: () => BigIntScalar };
const SKIP = { type: () => Int, nullable: true };
const TAKE = { type: () => Int, nullable: true, description: 'Maximum 500; default 50' };

/**
 * Price lists and their rules. Open without sign-in until role permissions exist;
 * creating a list or a rule needs a bearer token, since created_by must name a real user.
 */
@Authenticate({ optional: true })
@Resolver()
export class PriceListResolver {
  constructor(private readonly service: PriceListService) {}

  @Query(() => [PriceList], { description: 'Ordered by code' })
  priceLists(
    @Args('filter', { type: () => PriceListFilter, nullable: true }) filter?: PriceListFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.list(filter ?? {}, skip, take);
  }

  @Query(() => Int)
  priceListsCount(@Args('filter', { type: () => PriceListFilter, nullable: true }) filter?: PriceListFilter) {
    return this.service.count(filter ?? {});
  }

  @Query(() => PriceList, { nullable: true })
  priceList(@Args('id', ID) id: bigint) {
    return this.service.get(id);
  }

  @Mutation(() => PriceList, { description: 'Requires a bearer token: records the author' })
  createPriceList(@Args('data', { type: () => PriceListCreateInput }) data: PriceListCreateInput, @CurrentUser() user: AuthUser | null) {
    return this.service.create(data, requireAuthor(user));
  }

  @Mutation(() => PriceList)
  updatePriceList(@Args('id', ID) id: bigint, @Args('data', { type: () => PriceListUpdateInput }) data: PriceListUpdateInput) {
    return this.service.update(id, data);
  }

  @Mutation(() => PriceList, { description: 'Deletes the list and its rules. Fails while customers or sales use it; deactivate it instead' })
  deletePriceList(@Args('id', ID) id: bigint) {
    return this.service.delete(id);
  }

  @Query(() => [PriceListRule], { description: 'Rules of a list, by target and minimum quantity' })
  priceListRules(
    @Args('priceListId', ID) priceListId: bigint,
    @Args('filter', { type: () => PriceListRuleFilter, nullable: true }) filter?: PriceListRuleFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.rules(priceListId, filter ?? {}, skip, take);
  }

  @Query(() => PriceListRule, { nullable: true })
  priceListRule(@Args('id', ID) id: bigint) {
    return this.service.getRule(id);
  }

  @Mutation(() => PriceListRule, { description: 'Requires a bearer token: records the author' })
  createPriceListRule(
    @Args('data', { type: () => PriceListRuleCreateInput }) data: PriceListRuleCreateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.service.createRule(data, requireAuthor(user));
  }

  @Mutation(() => PriceListRule)
  updatePriceListRule(@Args('id', ID) id: bigint, @Args('data', { type: () => PriceListRuleUpdateInput }) data: PriceListRuleUpdateInput) {
    return this.service.updateRule(id, data);
  }

  @Mutation(() => PriceListRule)
  deletePriceListRule(@Args('id', ID) id: bigint) {
    return this.service.deleteRule(id);
  }
}
