// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { StockInventoryCountLine, StockInventoryCount, Product, Lot, ReasonStockMove } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => StockInventoryCountLine)
export class StockInventoryCountLineResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("inventoryCount", () => StockInventoryCount)
  inventoryCount(@Parent() parent: StockInventoryCountLine) {
    return parent.inventoryCountId == null ? null : this.crud.findById("stockInventoryCount", parent.inventoryCountId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: StockInventoryCountLine) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("lot", () => Lot, { nullable: true })
  lot(@Parent() parent: StockInventoryCountLine) {
    return parent.lotId == null ? null : this.crud.findById("lot", parent.lotId);
  }

  @ResolveField("reason", () => ReasonStockMove, { nullable: true })
  reason(@Parent() parent: StockInventoryCountLine) {
    return parent.reasonId == null ? null : this.crud.findById("reasonStockMove", parent.reasonId);
  }
}
