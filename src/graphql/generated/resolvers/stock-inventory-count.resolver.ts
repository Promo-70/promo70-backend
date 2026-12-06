// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { StockInventoryCountCreateInput, StockInventoryCountUpdateInput, StockInventoryCountWhereInput } from '../inputs.js';
import { StockInventoryCount, Warehouse, StockLocation, User, StockPicking, StockInventoryCountLine } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => StockInventoryCount)
export class StockInventoryCountResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [StockInventoryCount], { name: "stockInventoryCounts" })
  stockInventoryCounts(
    @Args('where', { type: () => StockInventoryCountWhereInput, nullable: true }) where?: StockInventoryCountWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCount", { where, skip, take });
  }

  @Query(() => Int, { name: "stockInventoryCountsCount" })
  stockInventoryCountsCount(@Args('where', { type: () => StockInventoryCountWhereInput, nullable: true }) where?: StockInventoryCountWhereInput) {
    return this.crud.count("stockInventoryCount", where);
  }

  @Query(() => StockInventoryCount, { name: "stockInventoryCount", nullable: true })
  stockInventoryCount(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("stockInventoryCount", id);
  }

  @Mutation(() => StockInventoryCount, { name: "createStockInventoryCount" })
  createStockInventoryCount(@Args('data', { type: () => StockInventoryCountCreateInput }) data: StockInventoryCountCreateInput) {
    return this.crud.create("stockInventoryCount", data);
  }

  @Mutation(() => StockInventoryCount, { name: "updateStockInventoryCount" })
  updateStockInventoryCount(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => StockInventoryCountUpdateInput }) data: StockInventoryCountUpdateInput,
  ) {
    return this.crud.update("stockInventoryCount", id, data, true);
  }

  @Mutation(() => StockInventoryCount, { name: "deleteStockInventoryCount" })
  deleteStockInventoryCount(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("stockInventoryCount", id);
  }

  @ResolveField("warehouse", () => Warehouse)
  warehouse(@Parent() parent: StockInventoryCount) {
    return parent.warehouseId == null ? null : this.crud.findById("warehouse", parent.warehouseId);
  }

  @ResolveField("location", () => StockLocation)
  location(@Parent() parent: StockInventoryCount) {
    return parent.locationId == null ? null : this.crud.findById("stockLocation", parent.locationId);
  }

  @ResolveField("countedByUser", () => User)
  countedByUser(@Parent() parent: StockInventoryCount) {
    return parent.countedBy == null ? null : this.crud.findById("user", parent.countedBy);
  }

  @ResolveField("reviewedByUser", () => User, { nullable: true })
  reviewedByUser(@Parent() parent: StockInventoryCount) {
    return parent.reviewedBy == null ? null : this.crud.findById("user", parent.reviewedBy);
  }

  @ResolveField("stockPickings", () => [StockPicking])
  stockPickings(
    @Parent() parent: StockInventoryCount,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { inventoryCountId: parent.id }, skip, take });
  }

  @ResolveField("stockInventoryCountLines", () => [StockInventoryCountLine])
  stockInventoryCountLines(
    @Parent() parent: StockInventoryCount,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCountLine", { where: { inventoryCountId: parent.id }, skip, take });
  }
}
