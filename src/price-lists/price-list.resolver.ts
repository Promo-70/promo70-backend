import { Args, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser, Public } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import type { AuthUser } from '../auth/auth.repository.js';
import { requireAuthor } from '../common/input.js';
import { PriceList, PriceListRule } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { PriceListPolicy } from './price-list.policy.js';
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
 * Price lists and their rules. Reads are open; writes require the `price_list.write` permission.
 */
@Resolver()
export class PriceListResolver {
  constructor(private readonly service: PriceListService) {}

  @Public()
  @Query(() => [PriceList], { description: 'Ordered by code' })
  priceLists(
    @Args('filter', { type: () => PriceListFilter, nullable: true }) filter?: PriceListFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.list(filter ?? {}, skip, take);
  }

  @Public()
  @Query(() => Int)
  priceListsCount(@Args('filter', { type: () => PriceListFilter, nullable: true }) filter?: PriceListFilter) {
    return this.service.count(filter ?? {});
  }

  @Public()
  @Query(() => PriceList, { nullable: true })
  priceList(@Args('id', ID) id: bigint) {
    return this.service.get(id);
  }

  @Can(PriceListPolicy, 'write')
  @Mutation(() => PriceList, { description: 'Requires price_list.write permission: records the author' })
  createPriceList(@Args('data', { type: () => PriceListCreateInput }) data: PriceListCreateInput, @CurrentUser() user: AuthUser | null) {
    return this.service.create(data, requireAuthor(user));
  }

  @Can(PriceListPolicy, 'write')
  @Mutation(() => PriceList)
  updatePriceList(@Args('id', ID) id: bigint, @Args('data', { type: () => PriceListUpdateInput }) data: PriceListUpdateInput) {
    return this.service.update(id, data);
  }

  @Can(PriceListPolicy, 'write')
  @Mutation(() => PriceList, { description: 'Deletes the list and its rules. Fails while customers or sales use it; deactivate it instead' })
  deletePriceList(@Args('id', ID) id: bigint) {
    return this.service.delete(id);
  }

  @Public()
  @Query(() => [PriceListRule], { description: 'Rules of a list, by target and minimum quantity' })
  priceListRules(
    @Args('priceListId', ID) priceListId: bigint,
    @Args('filter', { type: () => PriceListRuleFilter, nullable: true }) filter?: PriceListRuleFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.rules(priceListId, filter ?? {}, skip, take);
  }

  @Public()
  @Query(() => PriceListRule, { nullable: true })
  priceListRule(@Args('id', ID) id: bigint) {
    return this.service.getRule(id);
  }

  @Can(PriceListPolicy, 'write')
  @Mutation(() => PriceListRule, { description: 'Requires price_list.write permission: records the author' })
  createPriceListRule(
    @Args('data', { type: () => PriceListRuleCreateInput }) data: PriceListRuleCreateInput,
    @CurrentUser() user: AuthUser | null,
  ) {
    return this.service.createRule(data, requireAuthor(user));
  }

  @Can(PriceListPolicy, 'write')
  @Mutation(() => PriceListRule)
  updatePriceListRule(@Args('id', ID) id: bigint, @Args('data', { type: () => PriceListRuleUpdateInput }) data: PriceListRuleUpdateInput) {
    return this.service.updateRule(id, data);
  }

  @Can(PriceListPolicy, 'write')
  @Mutation(() => PriceListRule)
  deletePriceListRule(@Args('id', ID) id: bigint) {
    return this.service.deleteRule(id);
  }
}
