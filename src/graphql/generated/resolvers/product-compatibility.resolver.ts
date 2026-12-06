// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { ProductCompatibility, Product, Car, Engine, TechnicalSource, User } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Public()
@Resolver(() => ProductCompatibility)
export class ProductCompatibilityResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("product", () => Product)
  product(@Parent() parent: ProductCompatibility) {
    return parent.productId == null ? null : this.crud.findById("product", parent.productId);
  }

  @ResolveField("car", () => Car, { nullable: true })
  car(@Parent() parent: ProductCompatibility) {
    return parent.carId == null ? null : this.crud.findById("car", parent.carId);
  }

  @ResolveField("engine", () => Engine, { nullable: true })
  engine(@Parent() parent: ProductCompatibility) {
    return parent.engineId == null ? null : this.crud.findById("engine", parent.engineId);
  }

  @ResolveField("technicalSource", () => TechnicalSource)
  technicalSource(@Parent() parent: ProductCompatibility) {
    return parent.technicalSourceId == null ? null : this.crud.findById("technicalSource", parent.technicalSourceId);
  }

  @ResolveField("verifiedByUser", () => User)
  verifiedByUser(@Parent() parent: ProductCompatibility) {
    return parent.verifiedBy == null ? null : this.crud.findById("user", parent.verifiedBy);
  }
}
