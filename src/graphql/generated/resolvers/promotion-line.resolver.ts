// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { PromotionLine, Promotion, Product, SaleLine } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => PromotionLine)
export class PromotionLineResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("promotion", () => Promotion)
  promotion(@Parent() parent: PromotionLine) {
    return parent.promotionId == null ? null : this.crud.findById("promotion", parent.promotionId);
  }

  @ResolveField("product", () => Product)
  product(@Parent() parent: PromotionLine) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("saleLines", () => [SaleLine])
  saleLines(
    @Parent() parent: PromotionLine,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("saleLine", { where: { promotionLineId: parent.id }, skip, take });
  }
}
