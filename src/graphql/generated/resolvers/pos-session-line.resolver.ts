// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { POSSessionLine, POSSession, PaymentMethod, Currency } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => POSSessionLine)
export class POSSessionLineResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("posSession", () => POSSession)
  posSession(@Parent() parent: POSSessionLine) {
    return parent.posSessionId == null ? null : this.crud.findById("pOSSession", parent.posSessionId);
  }

  @ResolveField("paymentMethod", () => PaymentMethod)
  paymentMethod(@Parent() parent: POSSessionLine) {
    return parent.paymentMethodId == null ? null : this.crud.findById("paymentMethod", parent.paymentMethodId);
  }

  @ResolveField("currency", () => Currency)
  currency(@Parent() parent: POSSessionLine) {
    return parent.currencyId == null ? null : this.crud.findById("currency", parent.currencyId);
  }
}
