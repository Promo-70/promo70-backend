// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { ReasonStockMoveCreateInput, ReasonStockMoveUpdateInput, ReasonStockMoveWhereInput } from '../inputs.js';
import { ReasonStockMove, StockPicking, StockInventoryCountLine } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => ReasonStockMove)
export class ReasonStockMoveResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [ReasonStockMove], { name: "reasonStockMoves" })
  reasonStockMoves(
    @Args('where', { type: () => ReasonStockMoveWhereInput, nullable: true }) where?: ReasonStockMoveWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("reasonStockMove", { where, skip, take });
  }

  @Query(() => Int, { name: "reasonStockMovesCount" })
  reasonStockMovesCount(@Args('where', { type: () => ReasonStockMoveWhereInput, nullable: true }) where?: ReasonStockMoveWhereInput) {
    return this.crud.count("reasonStockMove", where);
  }

  @Query(() => ReasonStockMove, { name: "reasonStockMove", nullable: true })
  reasonStockMove(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("reasonStockMove", id);
  }

  @Mutation(() => ReasonStockMove, { name: "createReasonStockMove" })
  createReasonStockMove(@Args('data', { type: () => ReasonStockMoveCreateInput }) data: ReasonStockMoveCreateInput) {
    return this.crud.create("reasonStockMove", data);
  }

  @Mutation(() => ReasonStockMove, { name: "updateReasonStockMove" })
  updateReasonStockMove(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => ReasonStockMoveUpdateInput }) data: ReasonStockMoveUpdateInput,
  ) {
    return this.crud.update("reasonStockMove", id, data, false);
  }

  @Mutation(() => ReasonStockMove, { name: "deleteReasonStockMove" })
  deleteReasonStockMove(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("reasonStockMove", id);
  }

  @ResolveField("stockPickings", () => [StockPicking])
  stockPickings(
    @Parent() parent: ReasonStockMove,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockPicking", { where: { reasonId: parent.id }, skip, take });
  }

  @ResolveField("stockInventoryCountLines", () => [StockInventoryCountLine])
  stockInventoryCountLines(
    @Parent() parent: ReasonStockMove,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany("stockInventoryCountLine", { where: { reasonId: parent.id }, skip, take });
  }
}
