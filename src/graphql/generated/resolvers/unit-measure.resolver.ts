// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { UnitMeasureCreateInput, UnitMeasureUpdateInput, UnitMeasureWhereInput } from '../inputs.js';
import { UnitMeasure, CategoryUnitMeasure, Product } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => UnitMeasure)
export class UnitMeasureResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [UnitMeasure], { name: "unitMeasures" })
  unitMeasures(
    @Args('where', { type: () => UnitMeasureWhereInput, nullable: true }) where?: UnitMeasureWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("unitMeasure", { where, skip, take });
  }

  @Query(() => Int, { name: "unitMeasuresCount" })
  unitMeasuresCount(@Args('where', { type: () => UnitMeasureWhereInput, nullable: true }) where?: UnitMeasureWhereInput) {
    return this.crud.count("unitMeasure", where);
  }

  @Query(() => UnitMeasure, { name: "unitMeasure", nullable: true })
  unitMeasure(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("unitMeasure", id);
  }

  @Mutation(() => UnitMeasure, { name: "createUnitMeasure" })
  createUnitMeasure(@Args('data', { type: () => UnitMeasureCreateInput }) data: UnitMeasureCreateInput) {
    return this.crud.create("unitMeasure", data);
  }

  @Mutation(() => UnitMeasure, { name: "updateUnitMeasure" })
  updateUnitMeasure(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => UnitMeasureUpdateInput }) data: UnitMeasureUpdateInput,
  ) {
    return this.crud.update("unitMeasure", id, data, false);
  }

  @Mutation(() => UnitMeasure, { name: "deleteUnitMeasure" })
  deleteUnitMeasure(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("unitMeasure", id);
  }

  @ResolveField("category", () => CategoryUnitMeasure)
  category(@Parent() parent: UnitMeasure) {
    return parent.categoryId == null ? null : this.crud.findById("categoryUnitMeasure", parent.categoryId);
  }

  @ResolveField("products", () => [Product])
  products(
    @Parent() parent: UnitMeasure,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("product", { where: { unitMeasureId: parent.id }, skip, take });
  }
}
