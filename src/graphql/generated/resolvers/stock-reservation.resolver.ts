// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { StockReservation, Sale, SaleLine, Product, StockLocation, StockMove } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => StockReservation)
export class StockReservationResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("sale", () => Sale)
  sale(@Parent() parent: StockReservation) {
    return parent.saleId == null ? null : this.crud.findById("sale", parent.saleId);
  }

  @ResolveField("saleLine", () => SaleLine)
  saleLine(@Parent() parent: StockReservation) {
    return parent.saleLineId == null ? null : this.crud.findById("saleLine", parent.saleLineId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: StockReservation) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("location", () => StockLocation)
  location(@Parent() parent: StockReservation) {
    return parent.locationId == null ? null : this.crud.findById("stockLocation", parent.locationId);
  }

  @ResolveField("consumedMove", () => StockMove, { nullable: true })
  consumedMove(@Parent() parent: StockReservation) {
    return parent.consumedMoveId == null ? null : this.crud.findById("stockMove", parent.consumedMoveId);
  }
}
