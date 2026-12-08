// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { ManufacturerCreateInput, ManufacturerUpdateInput, ManufacturerWhereInput } from '../inputs.js';
import { Manufacturer, Product } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Manufacturer)
export class ManufacturerResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Manufacturer], { name: "manufacturers" })
  manufacturers(
    @Args('where', { type: () => ManufacturerWhereInput, nullable: true }) where?: ManufacturerWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("manufacturer", { where, skip, take });
  }

  @Query(() => Int, { name: "manufacturersCount" })
  manufacturersCount(@Args('where', { type: () => ManufacturerWhereInput, nullable: true }) where?: ManufacturerWhereInput) {
    return this.crud.count("manufacturer", where);
  }

  @Query(() => Manufacturer, { name: "manufacturer", nullable: true })
  manufacturer(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("manufacturer", id);
  }

  @Mutation(() => Manufacturer, { name: "createManufacturer" })
  createManufacturer(@Args('data', { type: () => ManufacturerCreateInput }) data: ManufacturerCreateInput) {
    return this.crud.create("manufacturer", data);
  }

  @Mutation(() => Manufacturer, { name: "updateManufacturer" })
  updateManufacturer(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => ManufacturerUpdateInput }) data: ManufacturerUpdateInput,
  ) {
    return this.crud.update("manufacturer", id, data, true);
  }

  @Mutation(() => Manufacturer, { name: "deleteManufacturer" })
  deleteManufacturer(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("manufacturer", id);
  }

  @ResolveField("products", () => [Product])
  products(
    @Parent() parent: Manufacturer,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("product", { where: { manufacturerId: parent.id }, skip, take });
  }
}
