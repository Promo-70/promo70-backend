import { Field, InputType, ObjectType } from '@nestjs/graphql';
import { ClientCar, Partner } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';

@ObjectType({
  description:
    'Consolidated customer profile with vehicles, paginated purchase history, and warranty claims (SC-04)',
})
export class CustomerProfile {
  @Field(() => Partner)
  partner!: Partner;

  @Field(() => [ClientCar], {
    description: 'Active vehicles saved by the customer',
  })
  cars!: ClientCar[];
}

@InputType({
  description: 'Registers a new vehicle for the signed-in customer (SC-04 RF-02)',
})
export class SaveMyCarInput {
  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Catalog Car.id (used directly as filter in searchByVehicle)',
  })
  carId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description: 'Optional license plate (normalized to uppercase without spaces)',
  })
  licensePlate?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Optional VIN (normalized to uppercase without spaces)',
  })
  vin?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Optional friendly alias, e.g. "Corolla Blanco"',
  })
  alias?: string | null;

  @Field(() => String, { nullable: true })
  notes?: string | null;
}

@InputType({
  description: 'Updates a vehicle owned by the signed-in customer (SC-04 RF-02)',
})
export class UpdateMyCarInput {
  @Field(() => BigIntScalar, { nullable: true })
  carId?: bigint | null;

  @Field(() => String, { nullable: true })
  licensePlate?: string | null;

  @Field(() => String, { nullable: true })
  vin?: string | null;

  @Field(() => String, { nullable: true })
  alias?: string | null;

  @Field(() => String, { nullable: true })
  notes?: string | null;
}
