import { Field, InputType } from '@nestjs/graphql';
import { BigIntScalar } from '../graphql/scalars.js';
import { QuoteLineInput } from '../sales/sales.types.js';

// Fields are nullable in the schema and checked in the service, so a missing value
// answers VAL-001 with the field name instead of a generic GraphQL validation error.

@InputType({
  description:
    'An online order from lines or from a quotation in force. Prices and rate always come from the server',
})
export class PlaceOrderInput {
  @Field(() => String, {
    nullable: true,
    description:
      'UUIDv7 made by the client; the same value returns the same order. Not used with quotePublicId: the order keeps the quotation publicId',
  })
  publicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Quotation in force to turn into the order, with its prices and rate. Leave lines empty',
  })
  quotePublicId?: string | null;

  @Field(() => [QuoteLineInput], {
    nullable: true,
    description: '1 to 100 lines, each product once (without quotePublicId)',
  })
  lines?: QuoteLineInput[] | null;

  @Field(() => String, {
    nullable: true,
    description: 'WEB (default) or MOBILE',
  })
  channel?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'PICKUP (default) or DELIVERY',
  })
  deliveryType?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'Required for DELIVERY, up to 500 characters',
  })
  deliveryAddress?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Who may receive or collect it; required for DELIVERY, up to 150 characters',
  })
  authorizedReceiver?: string | null;
}

@InputType({
  description:
    'A payment of an order with its receipt. It stays REPORTED until finance verifies it',
})
export class ReportPaymentInput {
  @Field(() => String, {
    nullable: true,
    description:
      'UUIDv7 made by the client; the same value returns the same payment',
  })
  publicId?: string | null;

  @Field(() => String, { nullable: true })
  orderPublicId?: string | null;

  @Field(() => BigIntScalar, { nullable: true })
  paymentMethodId?: bigint | null;

  @Field(() => String, {
    nullable: true,
    description: 'Required for electronic methods (requiresReference)',
  })
  referenceNumber?: string | null;

  @Field(() => String, {
    nullable: true,
    description: "Amount in the method's currency, above 0, up to 2 decimals",
  })
  amountOriginal?: string | null;

  @Field(() => String, {
    nullable: true,
    description: 'URL of the receipt image (http or https)',
  })
  receiptImageUrl?: string | null;
}
