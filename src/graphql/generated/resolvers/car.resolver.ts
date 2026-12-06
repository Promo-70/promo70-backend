// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { CarCreateInput, CarUpdateInput, CarWhereInput } from '../inputs.js';
import { Car, CarModel, Engine, ClientCar, ProductCompatibility } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Car)
export class CarResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Car], { name: "cars" })
  cars(
    @Args('where', { type: () => CarWhereInput, nullable: true }) where?: CarWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("car", { where, skip, take });
  }

  @Query(() => Int, { name: "carsCount" })
  carsCount(@Args('where', { type: () => CarWhereInput, nullable: true }) where?: CarWhereInput) {
    return this.crud.count("car", where);
  }

  @Query(() => Car, { name: "car", nullable: true })
  car(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("car", id);
  }

  @Mutation(() => Car, { name: "createCar" })
  createCar(@Args('data', { type: () => CarCreateInput }) data: CarCreateInput) {
    return this.crud.create("car", data);
  }

  @Mutation(() => Car, { name: "updateCar" })
  updateCar(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => CarUpdateInput }) data: CarUpdateInput,
  ) {
    return this.crud.update("car", id, data, true);
  }

  @Mutation(() => Car, { name: "deleteCar" })
  deleteCar(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("car", id);
  }

  @ResolveField("carModel", () => CarModel)
  carModel(@Parent() parent: Car) {
    return parent.carModelId == null ? null : this.crud.findById("carModel", parent.carModelId);
  }

  @ResolveField("engine", () => Engine)
  engine(@Parent() parent: Car) {
    return parent.engineId == null ? null : this.crud.findById("engine", parent.engineId);
  }

  @ResolveField("clientCars", () => [ClientCar])
  clientCars(
    @Parent() parent: Car,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("clientCar", { where: { carId: parent.id }, skip, take });
  }

  @ResolveField("productCompatibilities", () => [ProductCompatibility])
  productCompatibilities(
    @Parent() parent: Car,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productCompatibility", { where: { carId: parent.id }, skip, take });
  }
}
