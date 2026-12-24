import { Field, GraphQLISODateTime, InputType } from '@nestjs/graphql';
import { BigIntScalar } from '../graphql/scalars.js';

// Fields are nullable in the schema and checked in the service, so a missing value
// answers VAL-001 with the field name instead of a generic GraphQL validation error.

@InputType({ description: 'A POS terminal (till) of a warehouse (AF-05)' })
export class CreatePosInput {
  @Field(() => String, {
    nullable: true,
    description: 'Unique code, stored in upper case (CAJA-01)',
  })
  code?: string | null;

  @Field(() => String, { nullable: true })
  name?: string | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description:
      'Active warehouse whose stock the counter sales of this POS take',
  })
  warehouseId?: bigint | null;
}

@InputType({ description: 'Only the fields sent change (AF-05)' })
export class UpdatePosInput {
  @Field(() => String, { nullable: true })
  name?: string | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Refused while the POS has a running session',
  })
  warehouseId?: bigint | null;

  @Field(() => Boolean, {
    nullable: true,
    description: 'Deactivating is refused while the POS has a running session',
  })
  isActive?: boolean | null;
}

@InputType({
  description: 'The signed-in cashier opens a session on a POS (AF-05)',
})
export class OpenPosSessionInput {
  @Field(() => String, { nullable: true, description: 'POS.publicId' })
  posPublicId?: string | null;
}

@InputType({
  description: 'Filters of posSessions; the given fields combine with AND',
})
export class PosSessionFilter {
  @Field(() => String, { nullable: true, description: 'POS.publicId' })
  posPublicId?: string | null;

  @Field(() => BigIntScalar, { nullable: true })
  cashierId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description:
      'OPEN, CLOSING_CONTROL, CLOSED_MATCHED or CLOSED_WITH_DIFFERENCE',
  })
  status?: string | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  openedFrom?: Date | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  openedTo?: Date | null;
}
