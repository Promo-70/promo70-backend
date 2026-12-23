// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { Invoice, Sale, Purchase, WarrantyClaim, Partner, Rate, InvoiceLine, PaymentPartial } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => Invoice)
export class InvoiceResolver {
  constructor(private readonly crud: CrudService) {}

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
