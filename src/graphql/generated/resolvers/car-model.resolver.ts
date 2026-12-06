// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { CarModelCreateInput, CarModelUpdateInput, CarModelWhereInput } from '../inputs.js';
import { CarModel, CarBrand, Car } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => CarModel)
export class CarModelResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [CarModel], { name: "carModels" })
  carModels(
    @Args('where', { type: () => CarModelWhereInput, nullable: true }) where?: CarModelWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("carModel", { where, skip, take });
  }

  @Query(() => Int, { name: "carModelsCount" })
  carModelsCount(@Args('where', { type: () => CarModelWhereInput, nullable: true }) where?: CarModelWhereInput) {
    return this.crud.count("carModel", where);
  }

  @Query(() => CarModel, { name: "carModel", nullable: true })
  carModel(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("carModel", id);
  }

  @Mutation(() => CarModel, { name: "createCarModel" })
  createCarModel(@Args('data', { type: () => CarModelCreateInput }) data: CarModelCreateInput) {
    return this.crud.create("carModel", data);
  }

  @Mutation(() => CarModel, { name: "updateCarModel" })
  updateCarModel(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => CarModelUpdateInput }) data: CarModelUpdateInput,
  ) {
    return this.crud.update("carModel", id, data, true);
  }

  @Mutation(() => CarModel, { name: "deleteCarModel" })
  deleteCarModel(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("carModel", id);
  }

  @ResolveField("carBrand", () => CarBrand)
  carBrand(@Parent() parent: CarModel) {
    return parent.carBrandId == null ? null : this.crud.findById("carBrand", parent.carBrandId);
  }

  @ResolveField("cars", () => [Car])
  cars(
    @Parent() parent: CarModel,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("car", { where: { carModelId: parent.id }, skip, take });
  }
}
