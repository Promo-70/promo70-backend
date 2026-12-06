// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PaymentCreateInput, PaymentUpdateInput, PaymentWhereInput } from '../inputs.js';
import { Payment, Partner, PaymentMethod, POSSession, Currency, Rate, User, PaymentPartial } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Payment)
export class PaymentResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Payment], { name: "payments" })
  payments(
    @Args('where', { type: () => PaymentWhereInput, nullable: true }) where?: PaymentWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("payment", { where, skip, take });
  }

  @Query(() => Int, { name: "paymentsCount" })
  paymentsCount(@Args('where', { type: () => PaymentWhereInput, nullable: true }) where?: PaymentWhereInput) {
    return this.crud.count("payment", where);
  }

  @Query(() => Payment, { name: "payment", nullable: true })
  payment(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("payment", id);
  }

  @Mutation(() => Payment, { name: "createPayment" })
  createPayment(@Args('data', { type: () => PaymentCreateInput }) data: PaymentCreateInput) {
    return this.crud.create("payment", data);
  }

  @Mutation(() => Payment, { name: "updatePayment" })
  updatePayment(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PaymentUpdateInput }) data: PaymentUpdateInput,
  ) {
    return this.crud.update("payment", id, data, true);
  }

  @Mutation(() => Payment, { name: "deletePayment" })
  deletePayment(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("payment", id);
  }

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
