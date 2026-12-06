// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { InvoiceLineCreateInput, InvoiceLineUpdateInput, InvoiceLineWhereInput } from '../inputs.js';
import { InvoiceLine, Invoice, Product, Tax } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => InvoiceLine)
export class InvoiceLineResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [InvoiceLine], { name: "invoiceLines" })
  invoiceLines(
    @Args('where', { type: () => InvoiceLineWhereInput, nullable: true }) where?: InvoiceLineWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("invoiceLine", { where, skip, take });
  }

  @Query(() => Int, { name: "invoiceLinesCount" })
  invoiceLinesCount(@Args('where', { type: () => InvoiceLineWhereInput, nullable: true }) where?: InvoiceLineWhereInput) {
    return this.crud.count("invoiceLine", where);
  }

  @Query(() => InvoiceLine, { name: "invoiceLine", nullable: true })
  invoiceLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("invoiceLine", id);
  }

  @Mutation(() => InvoiceLine, { name: "createInvoiceLine" })
  createInvoiceLine(@Args('data', { type: () => InvoiceLineCreateInput }) data: InvoiceLineCreateInput) {
    return this.crud.create("invoiceLine", data);
  }

  @Mutation(() => InvoiceLine, { name: "updateInvoiceLine" })
  updateInvoiceLine(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => InvoiceLineUpdateInput }) data: InvoiceLineUpdateInput,
  ) {
    return this.crud.update("invoiceLine", id, data, false);
  }

  @Mutation(() => InvoiceLine, { name: "deleteInvoiceLine" })
  deleteInvoiceLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("invoiceLine", id);
  }

  @ResolveField("invoice", () => Invoice)
  invoice(@Parent() parent: InvoiceLine) {
    return parent.invoiceId == null ? null : this.crud.findById("invoice", parent.invoiceId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: InvoiceLine) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("tax", () => Tax, { nullable: true })
  tax(@Parent() parent: InvoiceLine) {
    return parent.taxId == null ? null : this.crud.findById("tax", parent.taxId);
  }
}
