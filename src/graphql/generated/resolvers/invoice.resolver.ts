// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { InvoiceCreateInput, InvoiceUpdateInput, InvoiceWhereInput } from '../inputs.js';
import { Invoice, Sale, Purchase, WarrantyClaim, Partner, Rate, InvoiceLine, PaymentPartial } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Invoice)
export class InvoiceResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Invoice], { name: "invoices" })
  invoices(
    @Args('where', { type: () => InvoiceWhereInput, nullable: true }) where?: InvoiceWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("invoice", { where, skip, take });
  }

  @Query(() => Int, { name: "invoicesCount" })
  invoicesCount(@Args('where', { type: () => InvoiceWhereInput, nullable: true }) where?: InvoiceWhereInput) {
    return this.crud.count("invoice", where);
  }

  @Query(() => Invoice, { name: "invoice", nullable: true })
  invoice(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("invoice", id);
  }

  @Mutation(() => Invoice, { name: "createInvoice" })
  createInvoice(@Args('data', { type: () => InvoiceCreateInput }) data: InvoiceCreateInput) {
    return this.crud.create("invoice", data);
  }

  @Mutation(() => Invoice, { name: "updateInvoice" })
  updateInvoice(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => InvoiceUpdateInput }) data: InvoiceUpdateInput,
  ) {
    return this.crud.update("invoice", id, data, false);
  }

  @Mutation(() => Invoice, { name: "deleteInvoice" })
  deleteInvoice(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("invoice", id);
  }

  @ResolveField("parent", () => Invoice, { nullable: true })
  parent(@Parent() parent: Invoice) {
    return parent.parentId == null ? null : this.crud.findById("invoice", parent.parentId);
  }

  @ResolveField("sale", () => Sale, { nullable: true })
  sale(@Parent() parent: Invoice) {
    return parent.saleId == null ? null : this.crud.findById("sale", parent.saleId);
  }

  @ResolveField("purchase", () => Purchase, { nullable: true })
  purchase(@Parent() parent: Invoice) {
    return parent.purchaseId == null ? null : this.crud.findById("purchase", parent.purchaseId);
  }

  @ResolveField("warrantyClaim", () => WarrantyClaim, { nullable: true })
  warrantyClaim(@Parent() parent: Invoice) {
    return parent.warrantyClaimId == null ? null : this.crud.findById("warrantyClaim", parent.warrantyClaimId);
  }

  @ResolveField("partner", () => Partner)
  partner(@Parent() parent: Invoice) {
    return parent.partnerId == null ? null : this.crud.findById("partner", parent.partnerId);
  }

  @ResolveField("rateRate", () => Rate)
  rateRate(@Parent() parent: Invoice) {
    return parent.rateId == null ? null : this.crud.findById("rate", parent.rateId);
  }

  @ResolveField("invoicesAsParent", () => [Invoice])
  invoicesAsParent(
    @Parent() parent: Invoice,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoice", { where: { parentId: parent.id }, skip, take });
  }

  @ResolveField("invoiceLines", () => [InvoiceLine])
  invoiceLines(
    @Parent() parent: Invoice,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("invoiceLine", { where: { invoiceId: parent.id }, skip, take });
  }

  @ResolveField("paymentPartials", () => [PaymentPartial])
  paymentPartials(
    @Parent() parent: Invoice,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("paymentPartial", { where: { invoiceId: parent.id }, skip, take });
  }
}
