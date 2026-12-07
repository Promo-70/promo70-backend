// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { ManufacturerBrand, Product } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Public()
@Resolver(() => ManufacturerBrand)
export class ManufacturerBrandResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("products", () => [Product])
  products(
    @Parent() parent: ManufacturerBrand,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("product", { where: { manufacturerBrandId: parent.id }, skip, take });
  }
}
