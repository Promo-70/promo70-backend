import { validationError } from '../common/validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import type { DeliveryType, SalesChannel } from '../graphql/generated/enums.js';

/** Online order rules without database access (GC-05). */

const MINUTE_MS = 60_000;
const AMOUNT = /^\d{1,16}(\.\d{1,2})?$/;

export interface DeliveryInput {
  deliveryType?: string | null;
  deliveryAddress?: string | null;
  authorizedReceiver?: string | null;
}

export interface Delivery {
  deliveryType: DeliveryType;
  deliveryAddress: string | null;
  authorizedReceiver: string | null;
}

/**
 * PICKUP (default) or DELIVERY. A delivery needs the address and the authorized receiver; a pickup
 * keeps an optional receiver (who may collect it) and no address.
 */
export function delivery(input: DeliveryInput): Delivery {
  const type = (input.deliveryType ?? 'PICKUP').trim().toUpperCase();
  if (type !== 'PICKUP' && type !== 'DELIVERY')
    throw validationError('deliveryType', 'INVALID');
  const address = text(input.deliveryAddress, 'deliveryAddress', 500);
  const receiver = text(input.authorizedReceiver, 'authorizedReceiver', 150);
  if (type === 'DELIVERY') {
    if (!address) throw validationError('deliveryAddress', 'REQUIRED');
    if (!receiver) throw validationError('authorizedReceiver', 'REQUIRED');
  }
  return {
    deliveryType: type,
    deliveryAddress: type === 'DELIVERY' ? address : null,
    authorizedReceiver: receiver,
  };
}

/** Online orders come from the web (default) or the mobile app; counter sales are GC-03. */
export function orderChannel(raw: string | null | undefined): SalesChannel {
  const value = (raw ?? 'WEB').trim().toUpperCase();
  if (value !== 'WEB' && value !== 'MOBILE')
    throw validationError('channel', 'INVALID');
  return value;
}

/** End of the reservation: now plus RESERVATION_TTL_MINUTES. */
export function reservationExpiry(now: Date, minutes: number): Date {
  return new Date(now.getTime() + minutes * MINUTE_MS);
}

export interface PaymentInput {
  publicId?: string | null;
  orderPublicId?: string | null;
  paymentMethodId?: bigint | null;
  referenceNumber?: string | null;
  amountOriginal?: string | null;
  receiptImageUrl?: string | null;
}

export interface PaymentFields {
  publicId: string;
  orderPublicId: string;
  paymentMethodId: bigint;
  referenceNumber: string | null;
  amountOriginal: Prisma.Decimal;
  receiptImageUrl: string;
}

/**
 * A reported payment: amount above 0 with up to 2 decimals in the method's currency, the receipt
 * URL (http or https) and, for electronic methods, the reference (RN-06).
 */
export function paymentFields(
  input: PaymentInput,
  requiresReference: boolean,
): PaymentFields {
  if (!input.publicId) throw validationError('publicId', 'REQUIRED');
  if (!input.orderPublicId) throw validationError('orderPublicId', 'REQUIRED');
  if (input.paymentMethodId == null)
    throw validationError('paymentMethodId', 'REQUIRED');
  const amount = input.amountOriginal?.trim();
  if (!amount) throw validationError('amountOriginal', 'REQUIRED');
  if (!AMOUNT.test(amount) || new Prisma.Decimal(amount).lte(0))
    throw validationError('amountOriginal', 'INVALID');
  const reference = text(input.referenceNumber, 'referenceNumber', 100);
  if (requiresReference && !reference)
    throw validationError('referenceNumber', 'REQUIRED');
  const url = text(input.receiptImageUrl, 'receiptImageUrl', 2000);
  if (!url) throw validationError('receiptImageUrl', 'REQUIRED');
  if (!isHttpUrl(url)) throw validationError('receiptImageUrl', 'INVALID');
  return {
    publicId: input.publicId,
    orderPublicId: input.orderPublicId,
    paymentMethodId: input.paymentMethodId,
    referenceNumber: reference,
    amountOriginal: new Prisma.Decimal(amount),
    receiptImageUrl: url,
  };
}

/**
 * USD equivalent of a payment: the amount itself in the base currency (USD), otherwise the amount
 * divided by the official rate, 2 decimals ROUND_HALF_UP.
 */
export function usdEquivalent(
  amount: Prisma.Decimal,
  inBaseCurrency: boolean,
  rate: Prisma.Decimal,
): Prisma.Decimal {
  const usd = inBaseCurrency ? amount : amount.div(rate);
  return usd.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

function text(
  value: string | null | undefined,
  field: string,
  max: number,
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) throw validationError(field, 'INVALID');
  return trimmed;
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

// ---- Fulfillment (GC-07) ----

export type FulfillmentStep = 'RECEIVED' | 'SENT' | 'DELIVERED' | 'CANCELLED';

/**
 * Allowed changes of fulfillment_status: RECEIVED to SENT, SENT to DELIVERED and, for an order
 * picked up at the store, RECEIVED to DELIVERED. Nothing leaves DELIVERED or CANCELLED here.
 */
export function canTransition(
  from: FulfillmentStep,
  to: FulfillmentStep,
  deliveryType: DeliveryType,
): boolean {
  if (from === 'RECEIVED' && to === 'SENT') return true;
  if (from === 'SENT' && to === 'DELIVERED') return true;
  return from === 'RECEIVED' && to === 'DELIVERED' && deliveryType === 'PICKUP';
}

/** Date the customer received the order: now by default, never in the future nor before it was sent. */
export function receivedAt(
  raw: Date | null | undefined,
  sentAt: Date | null,
  now: Date,
): Date {
  if (raw == null) return now;
  if (Number.isNaN(raw.getTime()) || raw > now)
    throw validationError('receivedAt', 'INVALID');
  if (sentAt && raw < sentAt) throw validationError('receivedAt', 'INVALID');
  return raw;
}

/** Caracas has no daylight saving time: UTC-4 all year. */
const CARACAS_OFFSET_MS = 4 * 3_600_000;

/**
 * Due date of a credit order: the receipt day in Caracas plus `days`, as a date without time
 * (midnight UTC, how Prisma writes a @db.Date).
 */
export function dueDate(received: Date, days: number): Date {
  const local = new Date(received.getTime() - CARACAS_OFFSET_MS);
  return new Date(
    Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth(),
      local.getUTCDate() + days,
    ),
  );
}

/** Days of a payment term: those of its last installment (the largest days_due). Null without lines. */
export function termDays(
  lines: ReadonlyArray<{ daysDue: number }>,
): number | null {
  return lines.length ? Math.max(...lines.map((l) => l.daysDue)) : null;
}
