// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { StockInventoryCountLineCreateInput, StockInventoryCountLineUpdateInput, StockInventoryCountLineWhereInput } from '../inputs.js';
import { StockInventoryCountLine, StockInventoryCount, Product, Lot, ReasonStockMove } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => StockInventoryCountLine)
export class StockInventoryCountLineResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [StockInventoryCountLine], { name: "stockInventoryCountLines" })
  stockInventoryCountLines(
    @Args('where', { type: () => StockInventoryCountLineWhereInput, nullable: true }) where?: StockInventoryCountLineWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCountLine", { where, skip, take });
  }

  @Query(() => Int, { name: "stockInventoryCountLinesCount" })
  stockInventoryCountLinesCount(@Args('where', { type: () => StockInventoryCountLineWhereInput, nullable: true }) where?: StockInventoryCountLineWhereInput) {
    return this.crud.count("stockInventoryCountLine", where);
  }

  @Query(() => StockInventoryCountLine, { name: "stockInventoryCountLine", nullable: true })
  stockInventoryCountLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("stockInventoryCountLine", id);
  }

  @Mutation(() => StockInventoryCountLine, { name: "createStockInventoryCountLine" })
  createStockInventoryCountLine(@Args('data', { type: () => StockInventoryCountLineCreateInput }) data: StockInventoryCountLineCreateInput) {
    return this.crud.create("stockInventoryCountLine", data);
  }

  @Mutation(() => StockInventoryCountLine, { name: "updateStockInventoryCountLine" })
  updateStockInventoryCountLine(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => StockInventoryCountLineUpdateInput }) data: StockInventoryCountLineUpdateInput,
  ) {
    return this.crud.update("stockInventoryCountLine", id, data, false);
  }

  @Mutation(() => StockInventoryCountLine, { name: "deleteStockInventoryCountLine" })
  deleteStockInventoryCountLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("stockInventoryCountLine", id);
  }

  @ResolveField("inventoryCount", () => StockInventoryCount)
  inventoryCount(@Parent() parent: StockInventoryCountLine) {
    return parent.inventoryCountId == null ? null : this.crud.findById("stockInventoryCount", parent.inventoryCountId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: StockInventoryCountLine) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("lot", () => Lot, { nullable: true })
  lot(@Parent() parent: StockInventoryCountLine) {
    return parent.lotId == null ? null : this.crud.findById("lot", parent.lotId);
  }

  @ResolveField("reason", () => ReasonStockMove, { nullable: true })
  reason(@Parent() parent: StockInventoryCountLine) {
    return parent.reasonId == null ? null : this.crud.findById("reasonStockMove", parent.reasonId);
  }
}
