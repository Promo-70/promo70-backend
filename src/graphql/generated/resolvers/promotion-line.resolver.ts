// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PromotionLineCreateInput, PromotionLineUpdateInput, PromotionLineWhereInput } from '../inputs.js';
import { PromotionLine, Promotion, Product, SaleLine } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => PromotionLine)
export class PromotionLineResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [PromotionLine], { name: "promotionLines" })
  promotionLines(
    @Args('where', { type: () => PromotionLineWhereInput, nullable: true }) where?: PromotionLineWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("promotionLine", { where, skip, take });
  }

  @Query(() => Int, { name: "promotionLinesCount" })
  promotionLinesCount(@Args('where', { type: () => PromotionLineWhereInput, nullable: true }) where?: PromotionLineWhereInput) {
    return this.crud.count("promotionLine", where);
  }

  @Query(() => PromotionLine, { name: "promotionLine", nullable: true })
  promotionLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("promotionLine", id);
  }

  @Mutation(() => PromotionLine, { name: "createPromotionLine" })
  createPromotionLine(@Args('data', { type: () => PromotionLineCreateInput }) data: PromotionLineCreateInput) {
    return this.crud.create("promotionLine", data);
  }

  @Mutation(() => PromotionLine, { name: "updatePromotionLine" })
  updatePromotionLine(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PromotionLineUpdateInput }) data: PromotionLineUpdateInput,
  ) {
    return this.crud.update("promotionLine", id, data, false);
  }

  @Mutation(() => PromotionLine, { name: "deletePromotionLine" })
  deletePromotionLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("promotionLine", id);
  }

  @ResolveField("promotion", () => Promotion)
  promotion(@Parent() parent: PromotionLine) {
    return parent.promotionId == null ? null : this.crud.findById("promotion", parent.promotionId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: PromotionLine) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("saleLines", () => [SaleLine])
  saleLines(
    @Parent() parent: PromotionLine,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("saleLine", { where: { promotionLineId: parent.id }, skip, take });
  }
}
