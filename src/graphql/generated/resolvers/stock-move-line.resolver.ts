// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { StockMoveLine, StockMove, Lot, StockLocation } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => StockMoveLine)
export class StockMoveLineResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("stockMove", () => StockMove)
  stockMove(@Parent() parent: StockMoveLine) {
    return parent.stockMoveId == null ? null : this.crud.findById("stockMove", parent.stockMoveId);
  }

  @ResolveField("lot", () => Lot, { nullable: true })
  lot(@Parent() parent: StockMoveLine) {
    return parent.lotId == null ? null : this.crud.findById("lot", parent.lotId);
  }

  @ResolveField("sourceLocation", () => StockLocation)
  sourceLocation(@Parent() parent: StockMoveLine) {
    return parent.sourceLocationId == null ? null : this.crud.findById("stockLocation", parent.sourceLocationId);
  }

  @ResolveField("destLocation", () => StockLocation)
  destLocation(@Parent() parent: StockMoveLine) {
    return parent.destLocationId == null ? null : this.crud.findById("stockLocation", parent.destLocationId);
  }
}
