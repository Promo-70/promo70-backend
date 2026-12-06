// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { StockQuantCreateInput, StockQuantUpdateInput, StockQuantWhereInput } from '../inputs.js';
import { StockQuant, Product, StockLocation, Lot } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => StockQuant)
export class StockQuantResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [StockQuant], { name: "stockQuants" })
  stockQuants(
    @Args('where', { type: () => StockQuantWhereInput, nullable: true }) where?: StockQuantWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("stockQuant", { where, skip, take });
  }

  @Query(() => Int, { name: "stockQuantsCount" })
  stockQuantsCount(@Args('where', { type: () => StockQuantWhereInput, nullable: true }) where?: StockQuantWhereInput) {
    return this.crud.count("stockQuant", where);
  }

  @Query(() => StockQuant, { name: "stockQuant", nullable: true })
  stockQuant(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("stockQuant", id);
  }

  @Mutation(() => StockQuant, { name: "createStockQuant" })
  createStockQuant(@Args('data', { type: () => StockQuantCreateInput }) data: StockQuantCreateInput) {
    return this.crud.create("stockQuant", data);
  }

  @Mutation(() => StockQuant, { name: "updateStockQuant" })
  updateStockQuant(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => StockQuantUpdateInput }) data: StockQuantUpdateInput,
  ) {
    return this.crud.update("stockQuant", id, data, true);
  }

  @Mutation(() => StockQuant, { name: "deleteStockQuant" })
  deleteStockQuant(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("stockQuant", id);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: StockQuant) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("location", () => StockLocation)
  location(@Parent() parent: StockQuant) {
    return parent.locationId == null ? null : this.crud.findById("stockLocation", parent.locationId);
  }

  @ResolveField("lot", () => Lot, { nullable: true })
  lot(@Parent() parent: StockQuant) {
    return parent.lotId == null ? null : this.crud.findById("lot", parent.lotId);
  }
}
