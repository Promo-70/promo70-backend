// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { StockMoveLineCreateInput, StockMoveLineUpdateInput, StockMoveLineWhereInput } from '../inputs.js';
import { StockMoveLine, StockMove, Lot, StockLocation } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => StockMoveLine)
export class StockMoveLineResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [StockMoveLine], { name: "stockMoveLines" })
  stockMoveLines(
    @Args('where', { type: () => StockMoveLineWhereInput, nullable: true }) where?: StockMoveLineWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("stockMoveLine", { where, skip, take });
  }

  @Query(() => Int, { name: "stockMoveLinesCount" })
  stockMoveLinesCount(@Args('where', { type: () => StockMoveLineWhereInput, nullable: true }) where?: StockMoveLineWhereInput) {
    return this.crud.count("stockMoveLine", where);
  }

  @Query(() => StockMoveLine, { name: "stockMoveLine", nullable: true })
  stockMoveLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("stockMoveLine", id);
  }

  @Mutation(() => StockMoveLine, { name: "createStockMoveLine" })
  createStockMoveLine(@Args('data', { type: () => StockMoveLineCreateInput }) data: StockMoveLineCreateInput) {
    return this.crud.create("stockMoveLine", data);
  }

  @Mutation(() => StockMoveLine, { name: "updateStockMoveLine" })
  updateStockMoveLine(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => StockMoveLineUpdateInput }) data: StockMoveLineUpdateInput,
  ) {
    return this.crud.update("stockMoveLine", id, data, false);
  }

  @Mutation(() => StockMoveLine, { name: "deleteStockMoveLine" })
  deleteStockMoveLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("stockMoveLine", id);
  }

  @ResolveField("stockMove", () => StockMove)
  stockMove(@Parent() parent: StockMoveLine) {
    return parent.stockMoveId == null ? null : this.crud.findById("stockMove", parent.stockMoveId);
  }

  @ResolveField("lot", () => Lot, { nullable: true })
  lot(@Parent() parent: StockMoveLine) {
    return parent.lotId == null ? null : this.crud.findById("lot", parent.lotId);
  }

  @ResolveField("sourceLocation", () => StockLocation)
  sourceLocation(@Parent() parent: StockMoveLine) {
    return parent.sourceLocationId == null ? null : this.crud.findById("stockLocation", parent.sourceLocationId);
  }

  @ResolveField("destLocation", () => StockLocation)
  destLocation(@Parent() parent: StockMoveLine) {
    return parent.destLocationId == null ? null : this.crud.findById("stockLocation", parent.destLocationId);
  }
}
