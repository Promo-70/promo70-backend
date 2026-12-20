// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { PurchaseLine, Purchase, Product, StockMove } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => PurchaseLine)
export class PurchaseLineResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("purchase", () => Purchase)
  purchase(@Parent() parent: PurchaseLine) {
    return parent.purchaseId == null ? null : this.crud.findById("purchase", parent.purchaseId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: PurchaseLine) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("stockMoves", () => [StockMove])
  stockMoves(
    @Parent() parent: PurchaseLine,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMove", { where: { purchaseLineId: parent.id }, skip, take });
  }
}
