// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { CategoryUnitMeasureCreateInput, CategoryUnitMeasureUpdateInput, CategoryUnitMeasureWhereInput } from '../inputs.js';
import { CategoryUnitMeasure, UnitMeasure } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => CategoryUnitMeasure)
export class CategoryUnitMeasureResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [CategoryUnitMeasure], { name: "categoryUnitMeasures" })
  categoryUnitMeasures(
    @Args('where', { type: () => CategoryUnitMeasureWhereInput, nullable: true }) where?: CategoryUnitMeasureWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("categoryUnitMeasure", { where, skip, take });
  }

  @Query(() => Int, { name: "categoryUnitMeasuresCount" })
  categoryUnitMeasuresCount(@Args('where', { type: () => CategoryUnitMeasureWhereInput, nullable: true }) where?: CategoryUnitMeasureWhereInput) {
    return this.crud.count("categoryUnitMeasure", where);
  }

  @Query(() => CategoryUnitMeasure, { name: "categoryUnitMeasure", nullable: true })
  categoryUnitMeasure(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("categoryUnitMeasure", id);
  }

  @Mutation(() => CategoryUnitMeasure, { name: "createCategoryUnitMeasure" })
  createCategoryUnitMeasure(@Args('data', { type: () => CategoryUnitMeasureCreateInput }) data: CategoryUnitMeasureCreateInput) {
    return this.crud.create("categoryUnitMeasure", data);
  }

  @Mutation(() => CategoryUnitMeasure, { name: "updateCategoryUnitMeasure" })
  updateCategoryUnitMeasure(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => CategoryUnitMeasureUpdateInput }) data: CategoryUnitMeasureUpdateInput,
  ) {
    return this.crud.update("categoryUnitMeasure", id, data, false);
  }

  @Mutation(() => CategoryUnitMeasure, { name: "deleteCategoryUnitMeasure" })
  deleteCategoryUnitMeasure(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("categoryUnitMeasure", id);
  }

  @ResolveField("unitMeasures", () => [UnitMeasure])
  unitMeasures(
    @Parent() parent: CategoryUnitMeasure,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("unitMeasure", { where: { categoryId: parent.id }, skip, take });
  }
}
