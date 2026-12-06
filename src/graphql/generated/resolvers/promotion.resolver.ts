// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PromotionCreateInput, PromotionUpdateInput, PromotionWhereInput } from '../inputs.js';
import { Promotion, User, PromotionLine } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Promotion)
export class PromotionResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Promotion], { name: "promotions" })
  promotions(
    @Args('where', { type: () => PromotionWhereInput, nullable: true }) where?: PromotionWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("promotion", { where, skip, take });
  }

  @Query(() => Int, { name: "promotionsCount" })
  promotionsCount(@Args('where', { type: () => PromotionWhereInput, nullable: true }) where?: PromotionWhereInput) {
    return this.crud.count("promotion", where);
  }

  @Query(() => Promotion, { name: "promotion", nullable: true })
  promotion(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("promotion", id);
  }

  @Mutation(() => Promotion, { name: "createPromotion" })
  createPromotion(@Args('data', { type: () => PromotionCreateInput }) data: PromotionCreateInput) {
    return this.crud.create("promotion", data);
  }

  @Mutation(() => Promotion, { name: "updatePromotion" })
  updatePromotion(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PromotionUpdateInput }) data: PromotionUpdateInput,
  ) {
    return this.crud.update("promotion", id, data, true);
  }

  @Mutation(() => Promotion, { name: "deletePromotion" })
  deletePromotion(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("promotion", id);
  }

  @ResolveField("createdByUser", () => User)
  createdByUser(@Parent() parent: Promotion) {
    return parent.createdBy == null ? null : this.crud.findById("user", parent.createdBy);
  }

  @ResolveField("promotionLines", () => [PromotionLine])
  promotionLines(
    @Parent() parent: Promotion,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("promotionLine", { where: { promotionId: parent.id }, skip, take });
  }
}
