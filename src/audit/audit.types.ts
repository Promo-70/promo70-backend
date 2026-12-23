import { Field, GraphQLISODateTime, InputType } from '@nestjs/graphql';
import { BigIntScalar } from '../graphql/scalars.js';

@InputType({
  description:
    'Filters for AuditLog queries. Date range (from/to) is required and capped at 31 days.',
})
export class AuditLogFilter {
  @Field(() => GraphQLISODateTime, {
    description: 'Inclusive start of the date range (ISO 8601)',
  })
  from!: Date;

  @Field(() => GraphQLISODateTime, {
    description:
      'Inclusive end of the date range (ISO 8601, max 31 days after from)',
  })
  to!: Date;

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'Filter by internal user id',
  })
  userId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Filter by AuditAction (e.g. CREATE, UPDATE, CANCEL, APPROVE, LOGIN)',
  })
  action?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Filter by audited entity table name (e.g. Product, Rate, User)',
  })
  entityName?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Filter by audited document publicId (UUID)',
  })
  entityPublicId?: string | null;
}
