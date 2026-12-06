// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { ProductEquivalence, Product, TechnicalSource, User } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Public()
@Resolver(() => ProductEquivalence)
export class ProductEquivalenceResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("product", () => Product)
  product(@Parent() parent: ProductEquivalence) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("equivalentProduct", () => Product)
  equivalentProduct(@Parent() parent: ProductEquivalence) {
    return parent.equivalentProductId == null ? null : this.crud.findById("product", parent.equivalentProductId);
  }

  @ResolveField("technicalSource", () => TechnicalSource)
  technicalSource(@Parent() parent: ProductEquivalence) {
    return parent.technicalSourceId == null ? null : this.crud.findById("technicalSource", parent.technicalSourceId);
  }

  @ResolveField("createdByUser", () => User)
  createdByUser(@Parent() parent: ProductEquivalence) {
    return parent.createdBy == null ? null : this.crud.findById("user", parent.createdBy);
  }
}
