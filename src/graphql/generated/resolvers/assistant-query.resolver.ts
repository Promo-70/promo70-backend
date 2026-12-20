// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { AssistantQuery, User, Product } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => AssistantQuery)
export class AssistantQueryResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("user", () => User, { nullable: true })
  user(@Parent() parent: AssistantQuery) {
    return parent.userId == null ? null : this.crud.findById("user", parent.userId);
  }

  @ResolveField("chosenProduct", () => Product, { nullable: true })
  chosenProduct(@Parent() parent: AssistantQuery) {
    return parent.chosenProductId == null ? null : this.crud.findById("product", parent.chosenProductId);
  }
}
