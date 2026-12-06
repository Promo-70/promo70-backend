// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { EngineCreateInput, EngineUpdateInput, EngineWhereInput } from '../inputs.js';
import { Engine, Car, ProductCompatibility } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => Engine)
export class EngineResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [Engine], { name: "engines" })
  engines(
    @Args('where', { type: () => EngineWhereInput, nullable: true }) where?: EngineWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("engine", { where, skip, take });
  }

  @Query(() => Int, { name: "enginesCount" })
  enginesCount(@Args('where', { type: () => EngineWhereInput, nullable: true }) where?: EngineWhereInput) {
    return this.crud.count("engine", where);
  }

  @Query(() => Engine, { name: "engine", nullable: true })
  engine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("engine", id);
  }

  @Mutation(() => Engine, { name: "createEngine" })
  createEngine(@Args('data', { type: () => EngineCreateInput }) data: EngineCreateInput) {
    return this.crud.create("engine", data);
  }

  @Mutation(() => Engine, { name: "updateEngine" })
  updateEngine(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => EngineUpdateInput }) data: EngineUpdateInput,
  ) {
    return this.crud.update("engine", id, data, true);
  }

  @Mutation(() => Engine, { name: "deleteEngine" })
  deleteEngine(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("engine", id);
  }

  @ResolveField("cars", () => [Car])
  cars(
    @Parent() parent: Engine,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("car", { where: { engineId: parent.id }, skip, take });
  }

  @ResolveField("productCompatibilities", () => [ProductCompatibility])
  productCompatibilities(
    @Parent() parent: Engine,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("productCompatibility", { where: { engineId: parent.id }, skip, take });
  }
}
