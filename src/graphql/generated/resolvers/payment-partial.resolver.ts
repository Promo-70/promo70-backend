// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PaymentPartialCreateInput, PaymentPartialUpdateInput, PaymentPartialWhereInput } from '../inputs.js';
import { PaymentPartial, Payment, Sale, Invoice } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => PaymentPartial)
export class PaymentPartialResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [PaymentPartial], { name: "paymentPartials" })
  paymentPartials(
    @Args('where', { type: () => PaymentPartialWhereInput, nullable: true }) where?: PaymentPartialWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("paymentPartial", { where, skip, take });
  }

  @Query(() => Int, { name: "paymentPartialsCount" })
  paymentPartialsCount(@Args('where', { type: () => PaymentPartialWhereInput, nullable: true }) where?: PaymentPartialWhereInput) {
    return this.crud.count("paymentPartial", where);
  }

  @Query(() => PaymentPartial, { name: "paymentPartial", nullable: true })
  paymentPartial(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("paymentPartial", id);
  }

  @Mutation(() => PaymentPartial, { name: "createPaymentPartial" })
  createPaymentPartial(@Args('data', { type: () => PaymentPartialCreateInput }) data: PaymentPartialCreateInput) {
    return this.crud.create("paymentPartial", data);
  }

  @Mutation(() => PaymentPartial, { name: "updatePaymentPartial" })
  updatePaymentPartial(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PaymentPartialUpdateInput }) data: PaymentPartialUpdateInput,
  ) {
    return this.crud.update("paymentPartial", id, data, false);
  }

  @Mutation(() => PaymentPartial, { name: "deletePaymentPartial" })
  deletePaymentPartial(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("paymentPartial", id);
  }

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
