// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PaymentTermLineCreateInput, PaymentTermLineUpdateInput, PaymentTermLineWhereInput } from '../inputs.js';
import { PaymentTermLine, PaymentTerm } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => PaymentTermLine)
export class PaymentTermLineResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [PaymentTermLine], { name: "paymentTermLines" })
  paymentTermLines(
    @Args('where', { type: () => PaymentTermLineWhereInput, nullable: true }) where?: PaymentTermLineWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("paymentTermLine", { where, skip, take });
  }

  @Query(() => Int, { name: "paymentTermLinesCount" })
  paymentTermLinesCount(@Args('where', { type: () => PaymentTermLineWhereInput, nullable: true }) where?: PaymentTermLineWhereInput) {
    return this.crud.count("paymentTermLine", where);
  }

  @Query(() => PaymentTermLine, { name: "paymentTermLine", nullable: true })
  paymentTermLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("paymentTermLine", id);
  }

  @Mutation(() => PaymentTermLine, { name: "createPaymentTermLine" })
  createPaymentTermLine(@Args('data', { type: () => PaymentTermLineCreateInput }) data: PaymentTermLineCreateInput) {
    return this.crud.create("paymentTermLine", data);
  }

  @Mutation(() => PaymentTermLine, { name: "updatePaymentTermLine" })
  updatePaymentTermLine(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PaymentTermLineUpdateInput }) data: PaymentTermLineUpdateInput,
  ) {
    return this.crud.update("paymentTermLine", id, data, false);
  }

  @Mutation(() => PaymentTermLine, { name: "deletePaymentTermLine" })
  deletePaymentTermLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("paymentTermLine", id);
  }

  @ResolveField("term", () => PaymentTerm)
  term(@Parent() parent: PaymentTermLine) {
    return parent.termId == null ? null : this.crud.findById("paymentTerm", parent.termId);
  }
}
