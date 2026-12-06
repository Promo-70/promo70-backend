// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { WarrantyClaimCreateInput, WarrantyClaimUpdateInput, WarrantyClaimWhereInput } from '../inputs.js';
import { WarrantyClaim, Sale, SaleLine, Partner, Product, User, StockPicking, Invoice } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => WarrantyClaim)
export class WarrantyClaimResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [WarrantyClaim], { name: "warrantyClaims" })
  warrantyClaims(
    @Args('where', { type: () => WarrantyClaimWhereInput, nullable: true }) where?: WarrantyClaimWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("warrantyClaim", { where, skip, take });
  }

  @Query(() => Int, { name: "warrantyClaimsCount" })
  warrantyClaimsCount(@Args('where', { type: () => WarrantyClaimWhereInput, nullable: true }) where?: WarrantyClaimWhereInput) {
    return this.crud.count("warrantyClaim", where);
  }

  @Query(() => WarrantyClaim, { name: "warrantyClaim", nullable: true })
  warrantyClaim(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("warrantyClaim", id);
  }

  @Mutation(() => WarrantyClaim, { name: "createWarrantyClaim" })
  createWarrantyClaim(@Args('data', { type: () => WarrantyClaimCreateInput }) data: WarrantyClaimCreateInput) {
    return this.crud.create("warrantyClaim", data);
  }

  @Mutation(() => WarrantyClaim, { name: "updateWarrantyClaim" })
  updateWarrantyClaim(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => WarrantyClaimUpdateInput }) data: WarrantyClaimUpdateInput,
  ) {
    return this.crud.update("warrantyClaim", id, data, true);
  }

  @Mutation(() => WarrantyClaim, { name: "deleteWarrantyClaim" })
  deleteWarrantyClaim(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("warrantyClaim", id);
  }

  @ResolveField("sale", () => Sale)
  sale(@Parent() parent: WarrantyClaim) {
    return parent.saleId == null ? null : this.crud.findById("sale", parent.saleId);
  }

  @ResolveField("saleLine", () => SaleLine)
  saleLine(@Parent() parent: WarrantyClaim) {
    return parent.saleLineId == null ? null : this.crud.findById("saleLine", parent.saleLineId);
  }

  @ResolveField("customer", () => Partner)
  customer(@Parent() parent: WarrantyClaim) {
    return parent.customerId == null ? null : this.crud.findById("partner", parent.customerId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: WarrantyClaim) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("evaluatedByUser", () => User, { nullable: true })
  evaluatedByUser(@Parent() parent: WarrantyClaim) {
    return parent.evaluatedBy == null ? null : this.crud.findById("user", parent.evaluatedBy);
  }

  @ResolveField("stockPickings", () => [StockPicking])
  stockPickings(
    @Parent() parent: WarrantyClaim,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { warrantyClaimId: parent.id }, skip, take });
  }

  @ResolveField("invoices", () => [Invoice])
  invoices(
    @Parent() parent: WarrantyClaim,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoice", { where: { warrantyClaimId: parent.id }, skip, take });
  }
}
