// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { ImportBatch, User } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => ImportBatch)
export class ImportBatchResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("uploadedByUser", () => User)
  uploadedByUser(@Parent() parent: ImportBatch) {
    return parent.uploadedBy == null ? null : this.crud.findById("user", parent.uploadedBy);
  }

  @ResolveField("approvedByUser", () => User, { nullable: true })
  approvedByUser(@Parent() parent: ImportBatch) {
    return parent.approvedBy == null ? null : this.crud.findById("user", parent.approvedBy);
  }
}
