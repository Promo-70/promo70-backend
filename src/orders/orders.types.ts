import {
  Field,
  GraphQLISODateTime,
  InputType,
  Int,
  ObjectType,
} from '@nestjs/graphql';
import { BigIntScalar, DecimalScalar } from '../graphql/scalars.js';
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

// ---- Order building support (GC-06) ----

@InputType({
  description:
    'Lines to price before placing the order. Nothing is reserved: placeOrder checks again',
})
export class OrderDraftInput {
  @Field(() => [QuoteLineInput], {
    nullable: true,
    description: '1 to 100 lines, each product once',
  })
  lines?: QuoteLineInput[] | null;
}

@ObjectType()
export class DraftLine {
  @Field(() => BigIntScalar)
  productId!: bigint;

  @Field()
  internalSku!: string;

  @Field()
  name!: string;

  @Field(() => DecimalScalar)
  qty!: string;

  @Field(() => DecimalScalar, {
    description:
      'Units free to sell now: on sellable shelves (no custody or damaged stock) minus those reserved',
  })
  availableQty!: string;

  @Field({ description: 'Whether availableQty covers qty' })
  inStock!: boolean;

  @Field(() => DecimalScalar)
  unitPriceUsd!: string;

  @Field(() => DecimalScalar)
  unitPriceVes!: string;

  @Field(() => DecimalScalar)
  subtotalUsd!: string;

  @Field(() => DecimalScalar)
  subtotalVes!: string;

  @Field(() => DecimalScalar, { description: 'Tax percentage of the product, added on top of the price (0 = exempt)' })
  taxPct!: string;

  @Field(() => DecimalScalar)
  taxAmountUsd!: string;

  @Field(() => DecimalScalar)
  taxAmountVes!: string;
}

@ObjectType()
export class DraftRate {
  @Field(() => DecimalScalar, { description: 'Bolivars per dollar' })
  value!: string;

  @Field(() => GraphQLISODateTime, {
    description: 'When it started to apply (BCV "Fecha Valor")',
  })
  effectiveDate!: Date;

  @Field(() => GraphQLISODateTime, {
    description: 'When it was registered',
  })
  registeredAt!: Date;
}

@ObjectType({
  description:
    "Summary of an order before placing it, at today's prices and the rate in force",
})
export class OrderDraft {
  @Field(() => [DraftLine])
  lines!: DraftLine[];

  @Field(() => [BigIntScalar], {
    description: 'Products left out: inactive, missing or without a price',
  })
  omittedProductIds!: bigint[];

  @Field(() => DecimalScalar)
  subtotalUsd!: string;

  @Field(() => DecimalScalar, { description: 'Sum of the lines\' taxes, added to the subtotal' })
  taxTotalUsd!: string;

  @Field(() => DecimalScalar)
  taxTotalVes!: string;

  @Field(() => DecimalScalar)
  totalUsd!: string;

  @Field(() => DecimalScalar)
  totalVes!: string;

  @Field(() => DraftRate)
  rate!: DraftRate;
}

@ObjectType({
  description:
    "A product the customer bought before. Repeat it through orderDraft: prices are today's",
})
export class PurchasedProduct {
  @Field(() => BigIntScalar)
  productId!: bigint;

  @Field()
  internalSku!: string;

  @Field()
  name!: string;

  @Field(() => Int, { description: 'Orders that included it' })
  timesPurchased!: number;

  @Field(() => DecimalScalar)
  totalQty!: string;

  @Field(() => DecimalScalar, { description: 'Quantity of the last order' })
  lastQty!: string;

  @Field(() => GraphQLISODateTime)
  lastPurchasedAt!: Date;
}

@ObjectType({ description: 'A change of the order status, with when it happened' })
export class OrderStatusEvent {
  @Field({ description: 'RECEIVED, SENT, DELIVERED or CANCELLED' })
  status!: string;

  @Field(() => GraphQLISODateTime)
  at!: Date;
}

@ObjectType({ description: 'A line of an order as the customer sees it' })
export class OrderStatusLine {
  @Field(() => BigIntScalar)
  productId!: bigint;

  @Field()
  internalSku!: string;

  @Field()
  name!: string;

  @Field(() => DecimalScalar)
  qty!: string;

  @Field(() => DecimalScalar)
  unitPriceUsd!: string;

  @Field(() => DecimalScalar)
  unitPriceVes!: string;

  @Field(() => DecimalScalar)
  subtotalUsd!: string;

  @Field(() => DecimalScalar)
  subtotalVes!: string;

  @Field(() => DecimalScalar, { description: 'Tax percentage of the product, added on top of the price (0 = exempt)' })
  taxPct!: string;

  @Field(() => DecimalScalar)
  taxAmountUsd!: string;

  @Field(() => DecimalScalar)
  taxAmountVes!: string;
}

@ObjectType({ description: 'A payment reported for the order' })
export class OrderStatusPayment {
  @Field()
  publicId!: string;

  @Field({ description: 'REPORTED (pending verification), VERIFIED or REJECTED' })
  status!: string;

  @Field(() => DecimalScalar, { description: 'Amount in the currency paid' })
  amountOriginal!: string;

  @Field(() => DecimalScalar)
  amountUsdEquivalent!: string;

  @Field(() => String, { nullable: true })
  referenceNumber!: string | null;

  @Field(() => GraphQLISODateTime)
  paymentDate!: Date;

  @Field(() => String, { nullable: true, description: 'Why it was rejected' })
  rejectionReason!: string | null;
}

@ObjectType({
  description:
    "The customer's view of an order: status with its dates, lines and payments. No costs or staff data",
})
export class OrderStatusView {
  @Field()
  publicId!: string;

  @Field()
  orderNumber!: string;

  @Field({ description: 'RECEIVED, SENT, DELIVERED or CANCELLED' })
  status!: string;

  @Field({ description: 'PICKUP or DELIVERY' })
  deliveryType!: string;

  @Field(() => String, { nullable: true })
  deliveryAddress!: string | null;

  @Field(() => String, { nullable: true })
  authorizedReceiver!: string | null;

  @Field()
  isCreditSale!: boolean;

  @Field(() => DecimalScalar, { description: 'Taxes included in totalUsd' })
  taxTotalUsd!: string;

  @Field(() => DecimalScalar, { description: 'Taxes included in totalVes' })
  taxTotalVes!: string;

  @Field(() => DecimalScalar)
  totalUsd!: string;

  @Field(() => DecimalScalar)
  totalVes!: string;

  @Field(() => DecimalScalar, { description: 'Bolivars per dollar of the order' })
  exchangeRateVes!: string;

  @Field(() => DecimalScalar)
  balanceDueUsd!: string;

  @Field(() => GraphQLISODateTime, { nullable: true })
  dueDate!: Date | null;

  @Field(() => GraphQLISODateTime)
  receivedAt!: Date;

  @Field(() => GraphQLISODateTime, { nullable: true })
  sentAt!: Date | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  deliveredAt!: Date | null;

  @Field(() => GraphQLISODateTime, { nullable: true })
  cancelledAt!: Date | null;

  @Field(() => String, { nullable: true, description: 'Why it was cancelled' })
  cancelReason!: string | null;

  @Field(() => [OrderStatusEvent], { description: 'Status changes, oldest first' })
  timeline!: OrderStatusEvent[];

  @Field({
    description:
      'NONE, REPORTED (awaiting verification), VERIFIED or REJECTED: the most advanced of its payments',
  })
  paymentStatus!: string;

  @Field(() => [OrderStatusLine])
  lines!: OrderStatusLine[];

  @Field(() => [OrderStatusPayment])
  payments!: OrderStatusPayment[];
}
