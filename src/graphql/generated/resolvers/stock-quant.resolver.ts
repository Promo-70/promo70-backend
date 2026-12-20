// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { StockQuant, Product, StockLocation, Lot } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => StockQuant)
export class StockQuantResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("product", () => Product)
  product(@Parent() parent: StockQuant) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("location", () => StockLocation)
  location(@Parent() parent: StockQuant) {
    return parent.locationId == null ? null : this.crud.findById("stockLocation", parent.locationId);
  }

  @ResolveField("lot", () => Lot, { nullable: true })
  lot(@Parent() parent: StockQuant) {
    return parent.lotId == null ? null : this.crud.findById("lot", parent.lotId);
  }
}
