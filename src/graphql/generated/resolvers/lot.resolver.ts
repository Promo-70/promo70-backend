// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { LotCreateInput, LotUpdateInput, LotWhereInput } from '../inputs.js';
import { Lot, Product, StockQuant, StockMoveLine, StockInventoryCountLine } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Lot)
export class LotResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Lot], { name: "lots" })
  lots(
    @Args('where', { type: () => LotWhereInput, nullable: true }) where?: LotWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("lot", { where, skip, take });
  }

  @Query(() => Int, { name: "lotsCount" })
  lotsCount(@Args('where', { type: () => LotWhereInput, nullable: true }) where?: LotWhereInput) {
    return this.crud.count("lot", where);
  }

  @Query(() => Lot, { name: "lot", nullable: true })
  lot(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("lot", id);
  }

  @Mutation(() => Lot, { name: "createLot" })
  createLot(@Args('data', { type: () => LotCreateInput }) data: LotCreateInput) {
    return this.crud.create("lot", data);
  }

  @Mutation(() => Lot, { name: "updateLot" })
  updateLot(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => LotUpdateInput }) data: LotUpdateInput,
  ) {
    return this.crud.update("lot", id, data, false);
  }

  @Mutation(() => Lot, { name: "deleteLot" })
  deleteLot(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("lot", id);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: Lot) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("stockQuants", () => [StockQuant])
  stockQuants(
    @Parent() parent: Lot,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockQuant", { where: { lotId: parent.id }, skip, take });
  }

  @ResolveField("stockMoveLines", () => [StockMoveLine])
  stockMoveLines(
    @Parent() parent: Lot,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMoveLine", { where: { lotId: parent.id }, skip, take });
  }

  @ResolveField("stockInventoryCountLines", () => [StockInventoryCountLine])
  stockInventoryCountLines(
    @Parent() parent: Lot,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCountLine", { where: { lotId: parent.id }, skip, take });
  }
}
