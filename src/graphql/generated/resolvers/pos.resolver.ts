// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { POS, Warehouse, POSSession } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => POS)
export class POSResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("warehouse", () => Warehouse)
  warehouse(@Parent() parent: POS) {
    return parent.warehouseId == null ? null : this.crud.findById("warehouse", parent.warehouseId);
  }

  @ResolveField("posSessions", () => [POSSession])
  posSessions(
    @Parent() parent: POS,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("pOSSession", { where: { posId: parent.id }, skip, take });
  }
}
