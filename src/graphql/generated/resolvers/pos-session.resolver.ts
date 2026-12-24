// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { POSSession, POS, User, Sale, Payment, POSSessionLine } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => POSSession)
export class POSSessionResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("pos", () => POS)
  pos(@Parent() parent: POSSession) {
    return parent.posId == null ? null : this.crud.findById("pOS", parent.posId);
  }

  @ResolveField("cashier", () => User)
  cashier(@Parent() parent: POSSession) {
    return parent.cashierId == null ? null : this.crud.findById("user", parent.cashierId);
  }

  @ResolveField("differenceAuthorizedByUser", () => User, { nullable: true })
  differenceAuthorizedByUser(@Parent() parent: POSSession) {
    return parent.differenceAuthorizedBy == null ? null : this.crud.findById("user", parent.differenceAuthorizedBy);
  }

  @ResolveField("sales", () => [Sale])
  sales(
    @Parent() parent: POSSession,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("sale", { where: { posSessionId: parent.id }, skip, take });
  }

  @ResolveField("payments", () => [Payment])
  payments(
    @Parent() parent: POSSession,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("payment", { where: { posSessionId: parent.id }, skip, take });
  }

  @ResolveField("posSessionLines", () => [POSSessionLine])
  posSessionLines(
    @Parent() parent: POSSession,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("pOSSessionLine", { where: { posSessionId: parent.id }, skip, take });
  }
}
