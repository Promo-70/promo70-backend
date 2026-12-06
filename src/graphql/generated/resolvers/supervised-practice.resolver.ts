// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { SupervisedPracticeCreateInput, SupervisedPracticeUpdateInput, SupervisedPracticeWhereInput } from '../inputs.js';
import { SupervisedPractice, User, ProcedureDocument } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => SupervisedPractice)
export class SupervisedPracticeResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [SupervisedPractice], { name: "supervisedPractices" })
  supervisedPractices(
    @Args('where', { type: () => SupervisedPracticeWhereInput, nullable: true }) where?: SupervisedPracticeWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("supervisedPractice", { where, skip, take });
  }

  @Query(() => Int, { name: "supervisedPracticesCount" })
  supervisedPracticesCount(@Args('where', { type: () => SupervisedPracticeWhereInput, nullable: true }) where?: SupervisedPracticeWhereInput) {
    return this.crud.count("supervisedPractice", where);
  }

  @Query(() => SupervisedPractice, { name: "supervisedPractice", nullable: true })
  supervisedPractice(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("supervisedPractice", id);
  }

  @Mutation(() => SupervisedPractice, { name: "createSupervisedPractice" })
  createSupervisedPractice(@Args('data', { type: () => SupervisedPracticeCreateInput }) data: SupervisedPracticeCreateInput) {
    return this.crud.create("supervisedPractice", data);
  }

  @Mutation(() => SupervisedPractice, { name: "updateSupervisedPractice" })
  updateSupervisedPractice(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => SupervisedPracticeUpdateInput }) data: SupervisedPracticeUpdateInput,
  ) {
    return this.crud.update("supervisedPractice", id, data, false);
  }

  @Mutation(() => SupervisedPractice, { name: "deleteSupervisedPractice" })
  deleteSupervisedPractice(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("supervisedPractice", id);
  }

  @ResolveField("traineeUser", () => User)
  traineeUser(@Parent() parent: SupervisedPractice) {
    return parent.traineeUserId == null ? null : this.crud.findById("user", parent.traineeUserId);
  }

  @ResolveField("supervisorUser", () => User)
  supervisorUser(@Parent() parent: SupervisedPractice) {
    return parent.supervisorUserId == null ? null : this.crud.findById("user", parent.supervisorUserId);
  }

  @ResolveField("procedureDocument", () => ProcedureDocument)
  procedureDocument(@Parent() parent: SupervisedPractice) {
    return parent.procedureDocumentId == null ? null : this.crud.findById("procedureDocument", parent.procedureDocumentId);
  }
}
