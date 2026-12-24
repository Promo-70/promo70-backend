// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and run pnpm db:generate
import { Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { ClientCar, Partner, Car } from '../models.js';

// Relation fields only: queries and mutations live in a hand-written module.
@Resolver(() => ClientCar)
export class ClientCarResolver {
  constructor(private readonly crud: CrudService) {}

  @ResolveField("partner", () => Partner)
  partner(@Parent() parent: ClientCar) {
    return parent.partnerId == null ? null : this.crud.findById("partner", parent.partnerId);
  }

  @ResolveField("car", () => Car)
  car(@Parent() parent: ClientCar) {
    return parent.carId == null ? null : this.crud.findById("car", parent.carId);
  }
}
