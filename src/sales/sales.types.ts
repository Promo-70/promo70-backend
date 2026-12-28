import { Field, InputType, ObjectType } from '@nestjs/graphql';
import { Invoice, Sale } from '../graphql/generated/models.js';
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
  @Field(() => BigIntScalar, {
    nullable: true,
    description:
      "A price list compatible with the customer (customerPriceLists) instead of their default one. Needs sales.priceList.override (FORBIDDEN otherwise); a list that is not compatible answers VAL-001 on priceListId. Empty = the customer's default list",
  })
  priceListId?: bigint | null;
}

// ---- Counter sales (GC-03) ----

@InputType({
  description:
    'A counter order draft on an open POS session. Prices and rate always come from the server',
})
export class CreateCounterOrderInput {
  @Field(() => String, {
    nullable: true,
    description:
      'UUIDv7 made by the client; the same value returns the same order',
  })
  publicId?: string | null;

  @Field(() => BigIntScalar, { nullable: true })
  customerId?: bigint | null;

  @Field(() => BigIntScalar, {
    nullable: true,
    description: 'OPEN POS session; the stock leaves its POS warehouse',
  })
  posSessionId?: bigint | null;

  @Field(() => [QuoteLineInput], {
    nullable: true,
    description: '1 to 100 lines, each product once',
  })
  lines?: QuoteLineInput[] | null;
  @Field(() => BigIntScalar, {
    nullable: true,
    description:
      "A price list compatible with the customer (customerPriceLists) instead of their default one. Needs sales.priceList.override (FORBIDDEN otherwise); a list that is not compatible answers VAL-001 on priceListId. Empty = the customer's default list",
  })
  priceListId?: bigint | null;
}

@InputType({
  description:
    'A payment collected at the till for a counter order. The rate is the official one of the day: it is not sent',
})
export class RegisterOrderPaymentInput {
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
}

@InputType({
  description:
    'Annulment of a confirmed sale (GC-10). Fields are nullable here and checked in the service, so a missing one answers VAL-001 with its name',
})
export class CancelSaleInput {
  @Field(() => String, { nullable: true })
  salePublicId?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'Required, up to 500 characters; kept on the sale and in the audit log',
  })
  reason?: string | null;

  @Field(() => String, {
    nullable: true,
    description:
      'UUIDv7 made by the client for the credit note: repeating the call with it returns the same result',
  })
  creditNotePublicId?: string | null;
}

@ObjectType({
  description: 'The annulled sale and the credit note issued for it',
})
export class CancelSalePayload {
  @Field(() => Sale)
  sale!: Sale;

  @Field(() => Invoice, {
    nullable: true,
    description:
      'NC for what was collected, at the rate of the receipt. Null when nothing was collected or the sale has no receipt (FC)',
  })
  creditNote!: Invoice | null;
}
