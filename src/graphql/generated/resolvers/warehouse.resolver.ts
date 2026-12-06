// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { WarehouseCreateInput, WarehouseUpdateInput, WarehouseWhereInput } from '../inputs.js';
import { Warehouse, StockLocation, RepositionRule, StockInventoryCount, POS } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Warehouse)
export class WarehouseResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Warehouse], { name: "warehouses" })
  warehouses(
    @Args('where', { type: () => WarehouseWhereInput, nullable: true }) where?: WarehouseWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("warehouse", { where, skip, take });
  }

  @Query(() => Int, { name: "warehousesCount" })
  warehousesCount(@Args('where', { type: () => WarehouseWhereInput, nullable: true }) where?: WarehouseWhereInput) {
    return this.crud.count("warehouse", where);
  }

  @Query(() => Warehouse, { name: "warehouse", nullable: true })
  warehouse(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("warehouse", id);
  }

  @Mutation(() => Warehouse, { name: "createWarehouse" })
  createWarehouse(@Args('data', { type: () => WarehouseCreateInput }) data: WarehouseCreateInput) {
    return this.crud.create("warehouse", data);
  }

  @Mutation(() => Warehouse, { name: "updateWarehouse" })
  updateWarehouse(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => WarehouseUpdateInput }) data: WarehouseUpdateInput,
  ) {
    return this.crud.update("warehouse", id, data, true);
  }

  @Mutation(() => Warehouse, { name: "deleteWarehouse" })
  deleteWarehouse(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("warehouse", id);
  }

  @ResolveField("stockLocations", () => [StockLocation])
  stockLocations(
    @Parent() parent: Warehouse,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockLocation", { where: { warehouseId: parent.id }, skip, take });
  }

  @ResolveField("repositionRules", () => [RepositionRule])
  repositionRules(
    @Parent() parent: Warehouse,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("repositionRule", { where: { warehouseId: parent.id }, skip, take });
  }

  @ResolveField("stockInventoryCounts", () => [StockInventoryCount])
  stockInventoryCounts(
    @Parent() parent: Warehouse,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCount", { where: { warehouseId: parent.id }, skip, take });
  }

  @ResolveField("poses", () => [POS])
  poses(
    @Parent() parent: Warehouse,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("pOS", { where: { warehouseId: parent.id }, skip, take });
  }
}
