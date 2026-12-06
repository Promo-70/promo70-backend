// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { RepositionRuleCreateInput, RepositionRuleUpdateInput, RepositionRuleWhereInput } from '../inputs.js';
import { RepositionRule, Product, Warehouse, Partner } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => RepositionRule)
export class RepositionRuleResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [RepositionRule], { name: "repositionRules" })
  repositionRules(
    @Args('where', { type: () => RepositionRuleWhereInput, nullable: true }) where?: RepositionRuleWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("repositionRule", { where, skip, take });
  }

  @Query(() => Int, { name: "repositionRulesCount" })
  repositionRulesCount(@Args('where', { type: () => RepositionRuleWhereInput, nullable: true }) where?: RepositionRuleWhereInput) {
    return this.crud.count("repositionRule", where);
  }

  @Query(() => RepositionRule, { name: "repositionRule", nullable: true })
  repositionRule(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("repositionRule", id);
  }

  @Mutation(() => RepositionRule, { name: "createRepositionRule" })
  createRepositionRule(@Args('data', { type: () => RepositionRuleCreateInput }) data: RepositionRuleCreateInput) {
    return this.crud.create("repositionRule", data);
  }

  @Mutation(() => RepositionRule, { name: "updateRepositionRule" })
  updateRepositionRule(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => RepositionRuleUpdateInput }) data: RepositionRuleUpdateInput,
  ) {
    return this.crud.update("repositionRule", id, data, true);
  }

  @Mutation(() => RepositionRule, { name: "deleteRepositionRule" })
  deleteRepositionRule(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("repositionRule", id);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: RepositionRule) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("warehouse", () => Warehouse)
  warehouse(@Parent() parent: RepositionRule) {
    return parent.warehouseId == null ? null : this.crud.findById("warehouse", parent.warehouseId);
  }

  @ResolveField("preferredSupplier", () => Partner, { nullable: true })
  preferredSupplier(@Parent() parent: RepositionRule) {
    return parent.preferredSupplierId == null ? null : this.crud.findById("partner", parent.preferredSupplierId);
  }
}
