// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PurchaseLineCreateInput, PurchaseLineUpdateInput, PurchaseLineWhereInput } from '../inputs.js';
import { PurchaseLine, Purchase, Product, StockMove } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => PurchaseLine)
export class PurchaseLineResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [PurchaseLine], { name: "purchaseLines" })
  purchaseLines(
    @Args('where', { type: () => PurchaseLineWhereInput, nullable: true }) where?: PurchaseLineWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("purchaseLine", { where, skip, take });
  }

  @Query(() => Int, { name: "purchaseLinesCount" })
  purchaseLinesCount(@Args('where', { type: () => PurchaseLineWhereInput, nullable: true }) where?: PurchaseLineWhereInput) {
    return this.crud.count("purchaseLine", where);
  }

  @Query(() => PurchaseLine, { name: "purchaseLine", nullable: true })
  purchaseLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("purchaseLine", id);
  }

  @Mutation(() => PurchaseLine, { name: "createPurchaseLine" })
  createPurchaseLine(@Args('data', { type: () => PurchaseLineCreateInput }) data: PurchaseLineCreateInput) {
    return this.crud.create("purchaseLine", data);
  }

  @Mutation(() => PurchaseLine, { name: "updatePurchaseLine" })
  updatePurchaseLine(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PurchaseLineUpdateInput }) data: PurchaseLineUpdateInput,
  ) {
    return this.crud.update("purchaseLine", id, data, false);
  }

  @Mutation(() => PurchaseLine, { name: "deletePurchaseLine" })
  deletePurchaseLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("purchaseLine", id);
  }

  @ResolveField("purchase", () => Purchase)
  purchase(@Parent() parent: PurchaseLine) {
    return parent.purchaseId == null ? null : this.crud.findById("purchase", parent.purchaseId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: PurchaseLine) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("stockMoves", () => [StockMove])
  stockMoves(
    @Parent() parent: PurchaseLine,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMove", { where: { purchaseLineId: parent.id }, skip, take });
  }
}
