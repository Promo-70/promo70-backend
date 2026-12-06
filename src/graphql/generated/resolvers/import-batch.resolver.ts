// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { ImportBatchCreateInput, ImportBatchUpdateInput, ImportBatchWhereInput } from '../inputs.js';
import { ImportBatch, User } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => ImportBatch)
export class ImportBatchResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [ImportBatch], { name: "importBatches" })
  importBatches(
    @Args('where', { type: () => ImportBatchWhereInput, nullable: true }) where?: ImportBatchWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("importBatch", { where, skip, take });
  }

  @Query(() => Int, { name: "importBatchesCount" })
  importBatchesCount(@Args('where', { type: () => ImportBatchWhereInput, nullable: true }) where?: ImportBatchWhereInput) {
    return this.crud.count("importBatch", where);
  }

  @Query(() => ImportBatch, { name: "importBatch", nullable: true })
  importBatch(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("importBatch", id);
  }

  @Mutation(() => ImportBatch, { name: "createImportBatch" })
  createImportBatch(@Args('data', { type: () => ImportBatchCreateInput }) data: ImportBatchCreateInput) {
    return this.crud.create("importBatch", data);
  }

  @Mutation(() => ImportBatch, { name: "updateImportBatch" })
  updateImportBatch(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => ImportBatchUpdateInput }) data: ImportBatchUpdateInput,
  ) {
    return this.crud.update("importBatch", id, data, true);
  }

  @Mutation(() => ImportBatch, { name: "deleteImportBatch" })
  deleteImportBatch(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("importBatch", id);
  }

  @ResolveField("uploadedByUser", () => User)
  uploadedByUser(@Parent() parent: ImportBatch) {
    return parent.uploadedBy == null ? null : this.crud.findById("user", parent.uploadedBy);
  }

  @ResolveField("approvedByUser", () => User, { nullable: true })
  approvedByUser(@Parent() parent: ImportBatch) {
    return parent.approvedBy == null ? null : this.crud.findById("user", parent.approvedBy);
  }
}
