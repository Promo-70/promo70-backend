// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { PaymentPartial, Payment, Sale, Invoice } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => PaymentPartial)
export class PaymentPartialResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("payment", () => Payment)
  payment(@Parent() parent: PaymentPartial) {
    return parent.paymentId == null ? null : this.crud.findById("payment", parent.paymentId);
  }

  @ResolveField("sale", () => Sale)
  sale(@Parent() parent: PaymentPartial) {
    return parent.saleId == null ? null : this.crud.findById("sale", parent.saleId);
  }

  @ResolveField("invoice", () => Invoice, { nullable: true })
  invoice(@Parent() parent: PaymentPartial) {
    return parent.invoiceId == null ? null : this.crud.findById("invoice", parent.invoiceId);
  }
}
