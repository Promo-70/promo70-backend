// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { Payment, Partner, PaymentMethod, POSSession, Currency, Rate, User, PaymentPartial } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => Payment)
export class PaymentResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("partner", () => Partner)
  partner(@Parent() parent: Payment) {
    return parent.partnerId == null ? null : this.crud.findById("partner", parent.partnerId);
  }

  @ResolveField("paymentMethod", () => PaymentMethod)
  paymentMethod(@Parent() parent: Payment) {
    return parent.paymentMethodId == null ? null : this.crud.findById("paymentMethod", parent.paymentMethodId);
  }

  @ResolveField("posSession", () => POSSession, { nullable: true })
  posSession(@Parent() parent: Payment) {
    return parent.posSessionId == null ? null : this.crud.findById("pOSSession", parent.posSessionId);
  }

  @ResolveField("currency", () => Currency)
  currency(@Parent() parent: Payment) {
    return parent.currencyId == null ? null : this.crud.findById("currency", parent.currencyId);
  }

  @ResolveField("rate", () => Rate)
  rate(@Parent() parent: Payment) {
    return parent.rateId == null ? null : this.crud.findById("rate", parent.rateId);
  }

  @ResolveField("reportedByUser", () => User, { nullable: true })
  reportedByUser(@Parent() parent: Payment) {
    return parent.reportedBy == null ? null : this.crud.findById("user", parent.reportedBy);
  }

  @ResolveField("verifiedByUser", () => User, { nullable: true })
  verifiedByUser(@Parent() parent: Payment) {
    return parent.verifiedBy == null ? null : this.crud.findById("user", parent.verifiedBy);
  }

  @ResolveField("paymentPartials", () => [PaymentPartial])
  paymentPartials(
    @Parent() parent: Payment,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("paymentPartial", { where: { paymentId: parent.id }, skip, take });
  }
}
