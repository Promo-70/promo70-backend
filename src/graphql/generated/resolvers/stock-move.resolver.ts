// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { StockMoveCreateInput, StockMoveUpdateInput, StockMoveWhereInput } from '../inputs.js';
import { StockMove, StockPicking, Product, StockLocation, PurchaseLine, SaleLine, StockReservation, StockMoveLine, StockLayer } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => StockMove)
export class StockMoveResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [StockMove], { name: "stockMoves" })
  stockMoves(
    @Args('where', { type: () => StockMoveWhereInput, nullable: true }) where?: StockMoveWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("stockMove", { where, skip, take });
  }

  @Query(() => Int, { name: "stockMovesCount" })
  stockMovesCount(@Args('where', { type: () => StockMoveWhereInput, nullable: true }) where?: StockMoveWhereInput) {
    return this.crud.count("stockMove", where);
  }

  @Query(() => StockMove, { name: "stockMove", nullable: true })
  stockMove(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("stockMove", id);
  }

  @Mutation(() => StockMove, { name: "createStockMove" })
  createStockMove(@Args('data', { type: () => StockMoveCreateInput }) data: StockMoveCreateInput) {
    return this.crud.create("stockMove", data);
  }

  @Mutation(() => StockMove, { name: "updateStockMove" })
  updateStockMove(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => StockMoveUpdateInput }) data: StockMoveUpdateInput,
  ) {
    return this.crud.update("stockMove", id, data, false);
  }

  @Mutation(() => StockMove, { name: "deleteStockMove" })
  deleteStockMove(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("stockMove", id);
  }

  @ResolveField("picking", () => StockPicking)
  picking(@Parent() parent: StockMove) {
    return parent.pickingId == null ? null : this.crud.findById("stockPicking", parent.pickingId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: StockMove) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("sourceLocation", () => StockLocation)
  sourceLocation(@Parent() parent: StockMove) {
    return parent.sourceLocationId == null ? null : this.crud.findById("stockLocation", parent.sourceLocationId);
  }

  @ResolveField("destLocation", () => StockLocation)
  destLocation(@Parent() parent: StockMove) {
    return parent.destLocationId == null ? null : this.crud.findById("stockLocation", parent.destLocationId);
  }

  @ResolveField("purchaseLine", () => PurchaseLine, { nullable: true })
  purchaseLine(@Parent() parent: StockMove) {
    return parent.purchaseLineId == null ? null : this.crud.findById("purchaseLine", parent.purchaseLineId);
  }

  @ResolveField("saleLine", () => SaleLine, { nullable: true })
  saleLine(@Parent() parent: StockMove) {
    return parent.saleLineId == null ? null : this.crud.findById("saleLine", parent.saleLineId);
  }

  @ResolveField("reversesMove", () => StockMove, { nullable: true })
  reversesMove(@Parent() parent: StockMove) {
    return parent.reversesMoveId == null ? null : this.crud.findById("stockMove", parent.reversesMoveId);
  }

  @ResolveField("stockReservations", () => [StockReservation])
  stockReservations(
    @Parent() parent: StockMove,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockReservation", { where: { consumedMoveId: parent.id }, skip, take });
  }

  @ResolveField("stockMoveAsReversesMove", () => StockMove, { nullable: true })
  stockMoveAsReversesMove(@Parent() parent: StockMove) {
    return this.crud.findFirst("stockMove", { reversesMoveId: parent.id });
  }

  @ResolveField("stockMoveLines", () => [StockMoveLine])
  stockMoveLines(
    @Parent() parent: StockMove,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMoveLine", { where: { stockMoveId: parent.id }, skip, take });
  }

  @ResolveField("stockLayers", () => [StockLayer])
  stockLayers(
    @Parent() parent: StockMove,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockLayer", { where: { stockMoveId: parent.id }, skip, take });
  }
}
