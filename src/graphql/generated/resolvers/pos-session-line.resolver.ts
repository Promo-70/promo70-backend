// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { POSSessionLineCreateInput, POSSessionLineUpdateInput, POSSessionLineWhereInput } from '../inputs.js';
import { POSSessionLine, POSSession, PaymentMethod, Currency } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => POSSessionLine)
export class POSSessionLineResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [POSSessionLine], { name: "posSessionLines" })
  posSessionLines(
    @Args('where', { type: () => POSSessionLineWhereInput, nullable: true }) where?: POSSessionLineWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("pOSSessionLine", { where, skip, take });
  }

  @Query(() => Int, { name: "posSessionLinesCount" })
  posSessionLinesCount(@Args('where', { type: () => POSSessionLineWhereInput, nullable: true }) where?: POSSessionLineWhereInput) {
    return this.crud.count("pOSSessionLine", where);
  }

  @Query(() => POSSessionLine, { name: "posSessionLine", nullable: true })
  posSessionLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("pOSSessionLine", id);
  }

  @Mutation(() => POSSessionLine, { name: "createPOSSessionLine" })
  createPOSSessionLine(@Args('data', { type: () => POSSessionLineCreateInput }) data: POSSessionLineCreateInput) {
    return this.crud.create("pOSSessionLine", data);
  }

  @Mutation(() => POSSessionLine, { name: "updatePOSSessionLine" })
  updatePOSSessionLine(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => POSSessionLineUpdateInput }) data: POSSessionLineUpdateInput,
  ) {
    return this.crud.update("pOSSessionLine", id, data, false);
  }

  @Mutation(() => POSSessionLine, { name: "deletePOSSessionLine" })
  deletePOSSessionLine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("pOSSessionLine", id);
  }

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
