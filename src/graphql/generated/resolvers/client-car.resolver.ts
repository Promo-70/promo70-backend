// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { ClientCarCreateInput, ClientCarUpdateInput, ClientCarWhereInput } from '../inputs.js';
import { ClientCar, Partner, Car } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => ClientCar)
export class ClientCarResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [ClientCar], { name: "clientCars" })
  clientCars(
    @Args('where', { type: () => ClientCarWhereInput, nullable: true }) where?: ClientCarWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("clientCar", { where, skip, take });
  }

  @Query(() => Int, { name: "clientCarsCount" })
  clientCarsCount(@Args('where', { type: () => ClientCarWhereInput, nullable: true }) where?: ClientCarWhereInput) {
    return this.crud.count("clientCar", where);
  }

  @Query(() => ClientCar, { name: "clientCar", nullable: true })
  clientCar(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("clientCar", id);
  }

  @Mutation(() => ClientCar, { name: "createClientCar" })
  createClientCar(@Args('data', { type: () => ClientCarCreateInput }) data: ClientCarCreateInput) {
    return this.crud.create("clientCar", data);
  }

  @Mutation(() => ClientCar, { name: "updateClientCar" })
  updateClientCar(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => ClientCarUpdateInput }) data: ClientCarUpdateInput,
  ) {
    return this.crud.update("clientCar", id, data, true);
  }

  @Mutation(() => ClientCar, { name: "deleteClientCar" })
  deleteClientCar(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("clientCar", id);
  }

  @ResolveField("partner", () => Partner)
  partner(@Parent() parent: ClientCar) {
    return parent.partnerId == null ? null : this.crud.findById("partner", parent.partnerId);
  }

  @ResolveField("car", () => Car)
  car(@Parent() parent: ClientCar) {
    return parent.carId == null ? null : this.crud.findById("car", parent.carId);
  }
}
