// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { CarBrandCreateInput, CarBrandUpdateInput, CarBrandWhereInput } from '../inputs.js';
import { CarBrand, CarModel } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => CarBrand)
export class CarBrandResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [CarBrand], { name: "carBrands" })
  carBrands(
    @Args('where', { type: () => CarBrandWhereInput, nullable: true }) where?: CarBrandWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("carBrand", { where, skip, take });
  }

  @Query(() => Int, { name: "carBrandsCount" })
  carBrandsCount(@Args('where', { type: () => CarBrandWhereInput, nullable: true }) where?: CarBrandWhereInput) {
    return this.crud.count("carBrand", where);
  }

  @Query(() => CarBrand, { name: "carBrand", nullable: true })
  carBrand(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("carBrand", id);
  }

  @Mutation(() => CarBrand, { name: "createCarBrand" })
  createCarBrand(@Args('data', { type: () => CarBrandCreateInput }) data: CarBrandCreateInput) {
    return this.crud.create("carBrand", data);
  }

  @Mutation(() => CarBrand, { name: "updateCarBrand" })
  updateCarBrand(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => CarBrandUpdateInput }) data: CarBrandUpdateInput,
  ) {
    return this.crud.update("carBrand", id, data, true);
  }

  @Mutation(() => CarBrand, { name: "deleteCarBrand" })
  deleteCarBrand(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("carBrand", id);
  }

  @ResolveField("carModels", () => [CarModel])
  carModels(
    @Parent() parent: CarBrand,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("carModel", { where: { carBrandId: parent.id }, skip, take });
  }
}
