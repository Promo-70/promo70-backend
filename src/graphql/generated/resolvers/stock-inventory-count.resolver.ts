// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { StockInventoryCount, Warehouse, StockLocation, User, StockPicking, StockInventoryCountLine } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => StockInventoryCount)
export class StockInventoryCountResolver {
  constructor(private readonly crud: CrudService) {}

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
