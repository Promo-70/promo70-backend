// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { StockReservationCreateInput, StockReservationUpdateInput, StockReservationWhereInput } from '../inputs.js';
import { StockReservation, Sale, SaleLine, Product, StockLocation, StockMove } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => StockReservation)
export class StockReservationResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [StockReservation], { name: "stockReservations" })
  stockReservations(
    @Args('where', { type: () => StockReservationWhereInput, nullable: true }) where?: StockReservationWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("stockReservation", { where, skip, take });
  }

  @Query(() => Int, { name: "stockReservationsCount" })
  stockReservationsCount(@Args('where', { type: () => StockReservationWhereInput, nullable: true }) where?: StockReservationWhereInput) {
    return this.crud.count("stockReservation", where);
  }

  @Query(() => StockReservation, { name: "stockReservation", nullable: true })
  stockReservation(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("stockReservation", id);
  }

  @Mutation(() => StockReservation, { name: "createStockReservation" })
  createStockReservation(@Args('data', { type: () => StockReservationCreateInput }) data: StockReservationCreateInput) {
    return this.crud.create("stockReservation", data);
  }

  @Mutation(() => StockReservation, { name: "updateStockReservation" })
  updateStockReservation(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => StockReservationUpdateInput }) data: StockReservationUpdateInput,
  ) {
    return this.crud.update("stockReservation", id, data, true);
  }

  @Mutation(() => StockReservation, { name: "deleteStockReservation" })
  deleteStockReservation(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("stockReservation", id);
  }

  @ResolveField("sale", () => Sale)
  sale(@Parent() parent: StockReservation) {
    return parent.saleId == null ? null : this.crud.findById("sale", parent.saleId);
  }

  @ResolveField("saleLine", () => SaleLine)
  saleLine(@Parent() parent: StockReservation) {
    return parent.saleLineId == null ? null : this.crud.findById("saleLine", parent.saleLineId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: StockReservation) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("location", () => StockLocation)
  location(@Parent() parent: StockReservation) {
    return parent.locationId == null ? null : this.crud.findById("stockLocation", parent.locationId);
  }

  @ResolveField("consumedMove", () => StockMove, { nullable: true })
  consumedMove(@Parent() parent: StockReservation) {
    return parent.consumedMoveId == null ? null : this.crud.findById("stockMove", parent.consumedMoveId);
  }
}
