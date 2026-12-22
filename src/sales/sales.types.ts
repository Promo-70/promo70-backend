import { Field, InputType } from '@nestjs/graphql';
import { BigIntScalar } from '../graphql/scalars.js';

// Fields are nullable in the schema and checked in the service, so a missing value
// answers VAL-001 with the field name instead of a generic GraphQL validation error.

@InputType()
export class QuoteLineInput {
  @Field(() => BigIntScalar, { nullable: true })
  productId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description: 'Above 0, up to 3 decimals, e.g. "2" or "1.5"',
  })
  qty?: string | null;
}

@InputType({
  description:
    'Prices always come from the server: the client never sends them',
})
export class RequestQuoteInput {
  @Field(() => String, {
    nullable: true,
    description:
      'UUIDv7 made by the client; the same value returns the same quotation',
  })
  publicId?: string | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description:
      'Customer partner. Only staff with sales.quote.create choose it; customers quote for themselves',
  })
  customerId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description:
      'WEB (default for customers), MOBILE or COUNTER (staff only, their default)',
  })
  channel?: string | null;

  @Field(() => [QuoteLineInput], {
    nullable: true,
    description: '1 to 100 lines, each product once',
  })
  lines?: QuoteLineInput[] | null;
}
