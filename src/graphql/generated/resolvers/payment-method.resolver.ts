// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { PaymentMethodCreateInput, PaymentMethodUpdateInput, PaymentMethodWhereInput } from '../inputs.js';
import { PaymentMethod, Currency, Payment, POSSessionLine } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => PaymentMethod)
export class PaymentMethodResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [PaymentMethod], { name: "paymentMethods" })
  paymentMethods(
    @Args('where', { type: () => PaymentMethodWhereInput, nullable: true }) where?: PaymentMethodWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("paymentMethod", { where, skip, take });
  }

  @Query(() => Int, { name: "paymentMethodsCount" })
  paymentMethodsCount(@Args('where', { type: () => PaymentMethodWhereInput, nullable: true }) where?: PaymentMethodWhereInput) {
    return this.crud.count("paymentMethod", where);
  }

  @Query(() => PaymentMethod, { name: "paymentMethod", nullable: true })
  paymentMethod(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("paymentMethod", id);
  }

  @Mutation(() => PaymentMethod, { name: "createPaymentMethod" })
  createPaymentMethod(@Args('data', { type: () => PaymentMethodCreateInput }) data: PaymentMethodCreateInput) {
    return this.crud.create("paymentMethod", data);
  }

  @Mutation(() => PaymentMethod, { name: "updatePaymentMethod" })
  updatePaymentMethod(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => PaymentMethodUpdateInput }) data: PaymentMethodUpdateInput,
  ) {
    return this.crud.update("paymentMethod", id, data, true);
  }

  @Mutation(() => PaymentMethod, { name: "deletePaymentMethod" })
  deletePaymentMethod(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("paymentMethod", id);
  }

  @ResolveField("currency", () => Currency)
  currency(@Parent() parent: PaymentMethod) {
    return parent.currencyId == null ? null : this.crud.findById("currency", parent.currencyId);
  }

  @ResolveField("payments", () => [Payment])
  payments(
    @Parent() parent: PaymentMethod,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("payment", { where: { paymentMethodId: parent.id }, skip, take });
  }

  @ResolveField("posSessionLines", () => [POSSessionLine])
  posSessionLines(
    @Parent() parent: PaymentMethod,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("pOSSessionLine", { where: { paymentMethodId: parent.id }, skip, take });
  }
}
