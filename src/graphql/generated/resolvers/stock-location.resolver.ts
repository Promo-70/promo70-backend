// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { StockLocationCreateInput, StockLocationUpdateInput, StockLocationWhereInput } from '../inputs.js';
import { StockLocation, Warehouse, StockQuant, StockReservation, StockPicking, StockMove, StockMoveLine, StockInventoryCount } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => StockLocation)
export class StockLocationResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [StockLocation], { name: "stockLocations" })
  stockLocations(
    @Args('where', { type: () => StockLocationWhereInput, nullable: true }) where?: StockLocationWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("stockLocation", { where, skip, take });
  }

  @Query(() => Int, { name: "stockLocationsCount" })
  stockLocationsCount(@Args('where', { type: () => StockLocationWhereInput, nullable: true }) where?: StockLocationWhereInput) {
    return this.crud.count("stockLocation", where);
  }

  @Query(() => StockLocation, { name: "stockLocation", nullable: true })
  stockLocation(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("stockLocation", id);
  }

  @Mutation(() => StockLocation, { name: "createStockLocation" })
  createStockLocation(@Args('data', { type: () => StockLocationCreateInput }) data: StockLocationCreateInput) {
    return this.crud.create("stockLocation", data);
  }

  @Mutation(() => StockLocation, { name: "updateStockLocation" })
  updateStockLocation(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => StockLocationUpdateInput }) data: StockLocationUpdateInput,
  ) {
    return this.crud.update("stockLocation", id, data, true);
  }

  @Mutation(() => StockLocation, { name: "deleteStockLocation" })
  deleteStockLocation(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("stockLocation", id);
  }

  @ResolveField("warehouse", () => Warehouse)
  warehouse(@Parent() parent: StockLocation) {
    return parent.warehouseId == null ? null : this.crud.findById("warehouse", parent.warehouseId);
  }

  @ResolveField("parent", () => StockLocation, { nullable: true })
  parent(@Parent() parent: StockLocation) {
    return parent.parentId == null ? null : this.crud.findById("stockLocation", parent.parentId);
  }

  @ResolveField("stockLocationsAsParent", () => [StockLocation])
  stockLocationsAsParent(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockLocation", { where: { parentId: parent.id }, skip, take });
  }

  @ResolveField("stockQuants", () => [StockQuant])
  stockQuants(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockQuant", { where: { locationId: parent.id }, skip, take });
  }

  @ResolveField("stockReservations", () => [StockReservation])
  stockReservations(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockReservation", { where: { locationId: parent.id }, skip, take });
  }

  @ResolveField("stockPickingsAsSourceLocation", () => [StockPicking])
  stockPickingsAsSourceLocation(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { sourceLocationId: parent.id }, skip, take });
  }

  @ResolveField("stockPickingsAsDestLocation", () => [StockPicking])
  stockPickingsAsDestLocation(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { destLocationId: parent.id }, skip, take });
  }

  @ResolveField("stockMovesAsSourceLocation", () => [StockMove])
  stockMovesAsSourceLocation(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMove", { where: { sourceLocationId: parent.id }, skip, take });
  }

  @ResolveField("stockMovesAsDestLocation", () => [StockMove])
  stockMovesAsDestLocation(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMove", { where: { destLocationId: parent.id }, skip, take });
  }

  @ResolveField("stockMoveLinesAsSourceLocation", () => [StockMoveLine])
  stockMoveLinesAsSourceLocation(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMoveLine", { where: { sourceLocationId: parent.id }, skip, take });
  }

  @ResolveField("stockMoveLinesAsDestLocation", () => [StockMoveLine])
  stockMoveLinesAsDestLocation(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMoveLine", { where: { destLocationId: parent.id }, skip, take });
  }

  @ResolveField("stockInventoryCounts", () => [StockInventoryCount])
  stockInventoryCounts(
    @Parent() parent: StockLocation,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCount", { where: { locationId: parent.id }, skip, take });
  }
}
