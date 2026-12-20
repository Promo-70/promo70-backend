// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { StockPicking, StockLocation, Purchase, Sale, WarrantyClaim, StockInventoryCount, ReasonStockMove, User, StockMove } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => StockPicking)
export class StockPickingResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("sourceLocation", () => StockLocation)
  sourceLocation(@Parent() parent: StockPicking) {
    return parent.sourceLocationId == null ? null : this.crud.findById("stockLocation", parent.sourceLocationId);
  }

  @ResolveField("destLocation", () => StockLocation)
  destLocation(@Parent() parent: StockPicking) {
    return parent.destLocationId == null ? null : this.crud.findById("stockLocation", parent.destLocationId);
  }

  @ResolveField("purchase", () => Purchase, { nullable: true })
  purchase(@Parent() parent: StockPicking) {
    return parent.purchaseId == null ? null : this.crud.findById("purchase", parent.purchaseId);
  }

  @ResolveField("sale", () => Sale, { nullable: true })
  sale(@Parent() parent: StockPicking) {
    return parent.saleId == null ? null : this.crud.findById("sale", parent.saleId);
  }

  @ResolveField("warrantyClaim", () => WarrantyClaim, { nullable: true })
  warrantyClaim(@Parent() parent: StockPicking) {
    return parent.warrantyClaimId == null ? null : this.crud.findById("warrantyClaim", parent.warrantyClaimId);
  }

  @ResolveField("inventoryCount", () => StockInventoryCount, { nullable: true })
  inventoryCount(@Parent() parent: StockPicking) {
    return parent.inventoryCountId == null ? null : this.crud.findById("stockInventoryCount", parent.inventoryCountId);
  }

  @ResolveField("reason", () => ReasonStockMove)
  reason(@Parent() parent: StockPicking) {
    return parent.reasonId == null ? null : this.crud.findById("reasonStockMove", parent.reasonId);
  }

  @ResolveField("createdByUser", () => User)
  createdByUser(@Parent() parent: StockPicking) {
    return parent.createdBy == null ? null : this.crud.findById("user", parent.createdBy);
  }

  @ResolveField("approvedByUser", () => User, { nullable: true })
  approvedByUser(@Parent() parent: StockPicking) {
    return parent.approvedBy == null ? null : this.crud.findById("user", parent.approvedBy);
  }

  @ResolveField("stockMoves", () => [StockMove])
  stockMoves(
    @Parent() parent: StockPicking,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockMove", { where: { pickingId: parent.id }, skip, take });
  }
}
