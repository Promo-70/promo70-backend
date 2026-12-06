// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { StockPickingCreateInput, StockPickingUpdateInput, StockPickingWhereInput } from '../inputs.js';
import { StockPicking, StockLocation, Purchase, Sale, WarrantyClaim, StockInventoryCount, ReasonStockMove, User, StockMove } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => StockPicking)
export class StockPickingResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [StockPicking], { name: "stockPickings" })
  stockPickings(
    @Args('where', { type: () => StockPickingWhereInput, nullable: true }) where?: StockPickingWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where, skip, take });
  }

  @Query(() => Int, { name: "stockPickingsCount" })
  stockPickingsCount(@Args('where', { type: () => StockPickingWhereInput, nullable: true }) where?: StockPickingWhereInput) {
    return this.crud.count("stockPicking", where);
  }

  @Query(() => StockPicking, { name: "stockPicking", nullable: true })
  stockPicking(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("stockPicking", id);
  }

  @Mutation(() => StockPicking, { name: "createStockPicking" })
  createStockPicking(@Args('data', { type: () => StockPickingCreateInput }) data: StockPickingCreateInput) {
    return this.crud.create("stockPicking", data);
  }

  @Mutation(() => StockPicking, { name: "updateStockPicking" })
  updateStockPicking(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => StockPickingUpdateInput }) data: StockPickingUpdateInput,
  ) {
    return this.crud.update("stockPicking", id, data, true);
  }

  @Mutation(() => StockPicking, { name: "deleteStockPicking" })
  deleteStockPicking(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("stockPicking", id);
  }

  @ResolveField("sourceLocation", () => StockLocation)
  sourceLocation(@Parent() parent: StockPicking) {
    return parent.sourceLocationId == null ? null : this.crud.findById("stockLocation", parent.sourceLocationId);
  }

  @ResolveField("destLocation", () => StockLocation)
  destLocation(@Parent() parent: StockPicking) {
    return parent.destLocationId == null ? null : this.crud.findById("stockLocation", parent.destLocationId);
  }

  @ResolveField("purchase", () => Purchase, { nullable: true })
  purchase(@Parent() parent: StockPicking) {
    return parent.purchaseId == null ? null : this.crud.findById("purchase", parent.purchaseId);
  }

  @ResolveField("sale", () => Sale, { nullable: true })
  sale(@Parent() parent: StockPicking) {
    return parent.saleId == null ? null : this.crud.findById("sale", parent.saleId);
  }

  @ResolveField("warrantyClaim", () => WarrantyClaim, { nullable: true })
  warrantyClaim(@Parent() parent: StockPicking) {
    return parent.warrantyClaimId == null ? null : this.crud.findById("warrantyClaim", parent.warrantyClaimId);
  }

  @ResolveField("inventoryCount", () => StockInventoryCount, { nullable: true })
  inventoryCount(@Parent() parent: StockPicking) {
    return parent.inventoryCountId == null ? null : this.crud.findById("stockInventoryCount", parent.inventoryCountId);
  }

  @ResolveField("reason", () => ReasonStockMove)
  reason(@Parent() parent: StockPicking) {
    return parent.reasonId == null ? null : this.crud.findById("reasonStockMove", parent.reasonId);
  }

  @ResolveField("createdByUser", () => User)
  createdByUser(@Parent() parent: StockPicking) {
    return parent.createdBy == null ? null : this.crud.findById("user", parent.createdBy);
  }

  @ResolveField("approvedByUser", () => User, { nullable: true })
  approvedByUser(@Parent() parent: StockPicking) {
    return parent.approvedBy == null ? null : this.crud.findById("user", parent.approvedBy);
  }

  @ResolveField("stockMoves", () => [StockMove])
  stockMoves(
    @Parent() parent: StockPicking,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMove", { where: { pickingId: parent.id }, skip, take });
  }
}
