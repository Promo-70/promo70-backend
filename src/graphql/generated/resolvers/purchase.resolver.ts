// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PurchaseCreateInput, PurchaseUpdateInput, PurchaseWhereInput } from '../inputs.js';
import { Purchase, Partner, Currency, Rate, User, StockPicking, PurchaseLine, Invoice } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Purchase)
export class PurchaseResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Purchase], { name: "purchases" })
  purchases(
    @Args('where', { type: () => PurchaseWhereInput, nullable: true }) where?: PurchaseWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("purchase", { where, skip, take });
  }

  @Query(() => Int, { name: "purchasesCount" })
  purchasesCount(@Args('where', { type: () => PurchaseWhereInput, nullable: true }) where?: PurchaseWhereInput) {
    return this.crud.count("purchase", where);
  }

  @Query(() => Purchase, { name: "purchase", nullable: true })
  purchase(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("purchase", id);
  }

  @Mutation(() => Purchase, { name: "createPurchase" })
  createPurchase(@Args('data', { type: () => PurchaseCreateInput }) data: PurchaseCreateInput) {
    return this.crud.create("purchase", data);
  }

  @Mutation(() => Purchase, { name: "updatePurchase" })
  updatePurchase(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PurchaseUpdateInput }) data: PurchaseUpdateInput,
  ) {
    return this.crud.update("purchase", id, data, true);
  }

  @Mutation(() => Purchase, { name: "deletePurchase" })
  deletePurchase(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("purchase", id);
  }

  @ResolveField("supplier", () => Partner)
  supplier(@Parent() parent: Purchase) {
    return parent.supplierId == null ? null : this.crud.findById("partner", parent.supplierId);
  }

  @ResolveField("currency", () => Currency)
  currency(@Parent() parent: Purchase) {
    return parent.currencyId == null ? null : this.crud.findById("currency", parent.currencyId);
  }

  @ResolveField("rate", () => Rate, { nullable: true })
  rate(@Parent() parent: Purchase) {
    return parent.rateId == null ? null : this.crud.findById("rate", parent.rateId);
  }

  @ResolveField("createdByUser", () => User)
  createdByUser(@Parent() parent: Purchase) {
    return parent.createdBy == null ? null : this.crud.findById("user", parent.createdBy);
  }

  @ResolveField("reviewedByUser", () => User, { nullable: true })
  reviewedByUser(@Parent() parent: Purchase) {
    return parent.reviewedBy == null ? null : this.crud.findById("user", parent.reviewedBy);
  }

  @ResolveField("stockPickings", () => [StockPicking])
  stockPickings(
    @Parent() parent: Purchase,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { purchaseId: parent.id }, skip, take });
  }

  @ResolveField("purchaseLines", () => [PurchaseLine])
  purchaseLines(
    @Parent() parent: Purchase,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("purchaseLine", { where: { purchaseId: parent.id }, skip, take });
  }

  @ResolveField("invoices", () => [Invoice])
  invoices(
    @Parent() parent: Purchase,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoice", { where: { purchaseId: parent.id }, skip, take });
  }
}
