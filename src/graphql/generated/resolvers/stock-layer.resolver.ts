// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { StockLayer, Product, StockMove } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => StockLayer)
export class StockLayerResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("product", () => Product)
  product(@Parent() parent: StockLayer) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("stockMove", () => StockMove)
  stockMove(@Parent() parent: StockLayer) {
    return parent.stockMoveId == null ? null : this.crud.findById("stockMove", parent.stockMoveId);
  }
}
