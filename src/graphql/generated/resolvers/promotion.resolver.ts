// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { Promotion, User, PromotionLine } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => Promotion)
export class PromotionResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("createdByUser", () => User)
  createdByUser(@Parent() parent: Promotion) {
    return parent.createdBy == null ? null : this.crud.findById("user", parent.createdBy);
  }

  @ResolveField("promotionLines", () => [PromotionLine])
  promotionLines(
    @Parent() parent: Promotion,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("promotionLine", { where: { promotionId: parent.id }, skip, take });
  }
}
