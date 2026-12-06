// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PaymentTermCreateInput, PaymentTermUpdateInput, PaymentTermWhereInput } from '../inputs.js';
import { PaymentTerm, PaymentTermLine, Partner, Sale } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => PaymentTerm)
export class PaymentTermResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [PaymentTerm], { name: "paymentTerms" })
  paymentTerms(
    @Args('where', { type: () => PaymentTermWhereInput, nullable: true }) where?: PaymentTermWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("paymentTerm", { where, skip, take });
  }

  @Query(() => Int, { name: "paymentTermsCount" })
  paymentTermsCount(@Args('where', { type: () => PaymentTermWhereInput, nullable: true }) where?: PaymentTermWhereInput) {
    return this.crud.count("paymentTerm", where);
  }

  @Query(() => PaymentTerm, { name: "paymentTerm", nullable: true })
  paymentTerm(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("paymentTerm", id);
  }

  @Mutation(() => PaymentTerm, { name: "createPaymentTerm" })
  createPaymentTerm(@Args('data', { type: () => PaymentTermCreateInput }) data: PaymentTermCreateInput) {
    return this.crud.create("paymentTerm", data);
  }

  @Mutation(() => PaymentTerm, { name: "updatePaymentTerm" })
  updatePaymentTerm(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PaymentTermUpdateInput }) data: PaymentTermUpdateInput,
  ) {
    return this.crud.update("paymentTerm", id, data, true);
  }

  @Mutation(() => PaymentTerm, { name: "deletePaymentTerm" })
  deletePaymentTerm(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("paymentTerm", id);
  }

  @ResolveField("paymentTermLines", () => [PaymentTermLine])
  paymentTermLines(
    @Parent() parent: PaymentTerm,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("paymentTermLine", { where: { termId: parent.id }, skip, take });
  }

  @ResolveField("partners", () => [Partner])
  partners(
    @Parent() parent: PaymentTerm,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("partner", { where: { paymentTermId: parent.id }, skip, take });
  }

  @ResolveField("sales", () => [Sale])
  sales(
    @Parent() parent: PaymentTerm,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { paymentTermId: parent.id }, skip, take });
  }
}
