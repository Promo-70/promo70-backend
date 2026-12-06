import { Module } from '@nestjs/common';
import { CrudService } from './crud.service.js';
import { GENERATED_RESOLVERS } from './generated/index.js';

/** CRUD resolvers generated from the data model (scripts/dbml/to-graphql.mjs). */
@Module({
  providers: [CrudService, ...GENERATED_RESOLVERS],
})
export class GraphqlApiModule {}
