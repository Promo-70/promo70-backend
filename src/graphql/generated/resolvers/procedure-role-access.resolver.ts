// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Public } from '@nestjs/authentication';
import { Args, Int, Mutation, Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
import { ProcedureRoleAccessCreateInput, ProcedureRoleAccessUpdateInput, ProcedureRoleAccessWhereInput } from '../inputs.js';
import { ProcedureRoleAccess, ProcedureDocument, Role } from '../models.js';

// Open on purpose until role permissions exist: no sign-in required.
@Public()
@Resolver(() => ProcedureRoleAccess)
export class ProcedureRoleAccessResolver {
  constructor(private readonly crud: CrudService) {}

  @Query(() => [ProcedureRoleAccess], { name: "procedureRoleAccesses" })
  procedureRoleAccesses(
    @Args('where', { type: () => ProcedureRoleAccessWhereInput, nullable: true }) where?: ProcedureRoleAccessWhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany("procedureRoleAccess", { where, skip, take });
  }

  @Query(() => Int, { name: "procedureRoleAccessesCount" })
  procedureRoleAccessesCount(@Args('where', { type: () => ProcedureRoleAccessWhereInput, nullable: true }) where?: ProcedureRoleAccessWhereInput) {
    return this.crud.count("procedureRoleAccess", where);
  }

  @Query(() => ProcedureRoleAccess, { name: "procedureRoleAccess", nullable: true })
  procedureRoleAccess(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById("procedureRoleAccess", id);
  }

  @Mutation(() => ProcedureRoleAccess, { name: "createProcedureRoleAccess" })
  createProcedureRoleAccess(@Args('data', { type: () => ProcedureRoleAccessCreateInput }) data: ProcedureRoleAccessCreateInput) {
    return this.crud.create("procedureRoleAccess", data);
  }

  @Mutation(() => ProcedureRoleAccess, { name: "updateProcedureRoleAccess" })
  updateProcedureRoleAccess(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => ProcedureRoleAccessUpdateInput }) data: ProcedureRoleAccessUpdateInput,
  ) {
    return this.crud.update("procedureRoleAccess", id, data, false);
  }

  @Mutation(() => ProcedureRoleAccess, { name: "deleteProcedureRoleAccess" })
  deleteProcedureRoleAccess(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete("procedureRoleAccess", id);
  }

  @ResolveField("procedureDocument", () => ProcedureDocument)
  procedureDocument(@Parent() parent: ProcedureRoleAccess) {
    return parent.procedureDocumentId == null ? null : this.crud.findById("procedureDocument", parent.procedureDocumentId);
  }

  @ResolveField("role", () => Role)
  role(@Parent() parent: ProcedureRoleAccess) {
    return parent.roleId == null ? null : this.crud.findById("role", parent.roleId);
  }
}
