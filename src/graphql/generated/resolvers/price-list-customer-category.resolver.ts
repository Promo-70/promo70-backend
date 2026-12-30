// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { PriceListCustomerCategory, PriceList } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => PriceListCustomerCategory)
export class PriceListCustomerCategoryResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("priceList", () => PriceList)
  priceList(@Parent() parent: PriceListCustomerCategory) {
    return parent.priceListId == null ? null : this.crud.findById("priceList", parent.priceListId);
  }
}
