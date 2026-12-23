// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { InvoiceLine, Invoice, Product, Tax } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => InvoiceLine)
export class InvoiceLineResolver {
  constructor(private readonly crud: CrudService) {}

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
