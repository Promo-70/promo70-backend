// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { TaxCreateInput, TaxUpdateInput, TaxWhereInput } from '../inputs.js';
import { Tax, Product, SaleLine, InvoiceLine } from '../models.js';

// Protected by src/rbac/rules.ts (and src/rbac/generated/rules.ts).
@Resolver(() => Tax)
export class TaxResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Tax], { name: "taxes" })
  taxes(
    @Args('where', { type: () => TaxWhereInput, nullable: true }) where?: TaxWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("tax", { where, skip, take });
  }

  @Query(() => Int, { name: "taxesCount" })
  taxesCount(@Args('where', { type: () => TaxWhereInput, nullable: true }) where?: TaxWhereInput) {
    return this.crud.count("tax", where);
  }

  @Query(() => Tax, { name: "tax", nullable: true })
  tax(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("tax", id);
  }

  @Mutation(() => Tax, { name: "createTax" })
  createTax(@Args('data', { type: () => TaxCreateInput }) data: TaxCreateInput) {
    return this.crud.create("tax", data);
  }

  @Mutation(() => Tax, { name: "updateTax" })
  updateTax(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => TaxUpdateInput }) data: TaxUpdateInput,
  ) {
    return this.crud.update("tax", id, data, true);
  }

  @Mutation(() => Tax, { name: "deleteTax" })
  deleteTax(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("tax", id);
  }

  @ResolveField("products", () => [Product])
  products(
    @Parent() parent: Tax,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("product", { where: { taxId: parent.id }, skip, take });
  }

  @ResolveField("saleLines", () => [SaleLine])
  saleLines(
    @Parent() parent: Tax,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("saleLine", { where: { taxId: parent.id }, skip, take });
  }

  @ResolveField("invoiceLines", () => [InvoiceLine])
  invoiceLines(
    @Parent() parent: Tax,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoiceLine", { where: { taxId: parent.id }, skip, take });
  }
}
