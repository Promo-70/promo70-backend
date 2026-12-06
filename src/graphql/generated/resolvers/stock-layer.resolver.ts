// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { StockLayerCreateInput, StockLayerUpdateInput, StockLayerWhereInput } from '../inputs.js';
import { StockLayer, Product, StockMove } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => StockLayer)
export class StockLayerResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [StockLayer], { name: "stockLayers" })
  stockLayers(
    @Args('where', { type: () => StockLayerWhereInput, nullable: true }) where?: StockLayerWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("stockLayer", { where, skip, take });
  }

  @Query(() => Int, { name: "stockLayersCount" })
  stockLayersCount(@Args('where', { type: () => StockLayerWhereInput, nullable: true }) where?: StockLayerWhereInput) {
    return this.crud.count("stockLayer", where);
  }

  @Query(() => StockLayer, { name: "stockLayer", nullable: true })
  stockLayer(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("stockLayer", id);
  }

  @Mutation(() => StockLayer, { name: "createStockLayer" })
  createStockLayer(@Args('data', { type: () => StockLayerCreateInput }) data: StockLayerCreateInput) {
    return this.crud.create("stockLayer", data);
  }

  @Mutation(() => StockLayer, { name: "updateStockLayer" })
  updateStockLayer(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => StockLayerUpdateInput }) data: StockLayerUpdateInput,
  ) {
    return this.crud.update("stockLayer", id, data, false);
  }

  @Mutation(() => StockLayer, { name: "deleteStockLayer" })
  deleteStockLayer(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("stockLayer", id);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: StockLayer) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("stockMove", () => StockMove)
  stockMove(@Parent() parent: StockLayer) {
    return parent.stockMoveId == null ? null : this.crud.findById("stockMove", parent.stockMoveId);
  }
}
