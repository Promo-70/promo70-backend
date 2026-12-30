import { validationError } from '../common/validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import type { DeliveryType, SalesChannel } from '../graphql/generated/enums.js';
import type { OrderStatusRow } from './order-status.repository.js';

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

// USD equivalent of a payment: shared with counter sales (GC-03).
export { usdEquivalent } from '../sales/sales.rules.js';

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
 * Due date of a credit order: the confirmation day in Caracas plus `days`, as a date without time
 * (midnight UTC, how Prisma writes a @db.Date). Same rule as CreditService at confirmation.
 */
export function dueDate(confirmedAt: Date, days: number): Date {
  const local = new Date(confirmedAt.getTime() - CARACAS_OFFSET_MS);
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

const FULFILLMENT_STEPS: readonly FulfillmentStep[] = [
  'RECEIVED',
  'SENT',
  'DELIVERED',
  'CANCELLED',
];

/** Status filter of the customer's order list: empty means every status. */
export function fulfillmentFilter(
  raw: string | null | undefined,
): FulfillmentStep | null {
  const value = raw?.trim().toUpperCase();
  if (!value) return null;
  if (!(FULFILLMENT_STEPS as readonly string[]).includes(value))
    throw validationError('status', 'INVALID');
  return value as FulfillmentStep;
}

const PAYMENT_RANK = { REJECTED: 1, REPORTED: 2, VERIFIED: 3 } as const;

/** The most advanced status among the order's payments: VERIFIED over REPORTED over REJECTED. */
export function paymentStatusOf(
  payments: ReadonlyArray<{ status: keyof typeof PAYMENT_RANK }>,
): 'NONE' | keyof typeof PAYMENT_RANK {
  let best: 'NONE' | keyof typeof PAYMENT_RANK = 'NONE';
  for (const { status } of payments)
    if (best === 'NONE' || PAYMENT_RANK[status] > PAYMENT_RANK[best])
      best = status;
  return best;
}

/**
 * The customer's view of an order (GC-08): its fulfillment status, a timeline with the date of
 * each change (received when it was confirmed), lines and payments. Copies only the fields the
 * customer may see, so costs and staff data never reach the response.
 */
export function orderStatusView(row: OrderStatusRow) {
  const receivedAt = row.confirmedAt ?? row.createdAt;
  const timeline = (
    [
      ['RECEIVED', receivedAt],
      ['SENT', row.sentAt],
      ['DELIVERED', row.deliveredAt],
      ['CANCELLED', row.cancelledAt],
    ] as const
  )
    .filter((event): event is readonly [FulfillmentStep, Date] => event[1] != null)
    .map(([status, at]) => ({ status, at }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  return {
    publicId: row.publicId,
    orderNumber: row.orderNumber,
    status: row.status === 'CANCELLED' ? 'CANCELLED' : row.fulfillmentStatus,
    deliveryType: row.deliveryType,
    deliveryAddress: row.deliveryAddress,
    authorizedReceiver: row.authorizedReceiver,
    isCreditSale: row.isCreditSale,
    totalUsd: row.totalUsd,
    totalVes: row.totalVes,
    exchangeRateVes: row.exchangeRateVes,
    balanceDueUsd: row.balanceDueUsd,
    dueDate: row.dueDate,
    receivedAt,
    sentAt: row.sentAt,
    deliveredAt: row.deliveredAt,
    cancelledAt: row.cancelledAt,
    cancelReason: row.cancelReason,
    timeline,
    paymentStatus: paymentStatusOf(row.payments),
    lines: row.lines.map((line) => ({ ...line })),
    payments: row.payments.map((payment) => ({ ...payment })),
  };
}

export type CancelDecision =
  | 'CANCEL'
  | 'ALREADY_CANCELLED'
  | 'NOT_CANCELLABLE'
  | 'PAYMENT_VERIFIED';

/**
 * Whether an order may be cancelled (GC-09). Only an order still RECEIVED (CONFIRMED, not sent nor
 * delivered) is cancelled here; a cancelled one is returned as it is. A verified payment blocks it
 * for anyone: voiding a paid order is the business's annulment (cancelSale, GC-10).
 */
export function canCancel(
  order: { status: string; fulfillmentStatus: string },
  paymentStatuses: readonly string[],
): CancelDecision {
  if (order.status === 'CANCELLED') return 'ALREADY_CANCELLED';
  if (order.status !== 'CONFIRMED' || order.fulfillmentStatus !== 'RECEIVED')
    return 'NOT_CANCELLABLE';
  if (paymentStatuses.includes('VERIFIED')) return 'PAYMENT_VERIFIED';
  return 'CANCEL';
}

/** Cancellation reason: required from the business, up to 500 characters. */
export function cancelReason(raw: string | null | undefined): string {
  const value = raw?.trim() ?? '';
  if (!value) throw validationError('reason', 'REQUIRED');
  if (value.length > 500) throw validationError('reason', 'INVALID');
  return value;
}
