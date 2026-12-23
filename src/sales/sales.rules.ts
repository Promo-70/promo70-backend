import { validationError } from '../common/validation-error.js';
import { Prisma } from '../generated/prisma/client.js';

/** Quotation rules without database access (GC-04). */

export const MAX_QUOTE_LINES = 100;
const DAY_MS = 86_400_000;
const QTY = /^\d{1,15}(\.\d{1,3})?$/;

const money = (value: Prisma.Decimal) =>
  value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export interface QuoteLineInput {
  productId?: bigint | null;
  qty?: number | string | null;
}

export interface QuoteLineRequest {
  productId: bigint;
  qty: Prisma.Decimal;
}

/** Lines of a quotation: 1 to 100, each product once, quantity above 0 with up to 3 decimals. */
export function quoteLines(
  lines: readonly QuoteLineInput[] | null | undefined,
): QuoteLineRequest[] {
  if (!lines || lines.length === 0) throw validationError('lines', 'REQUIRED');
  if (lines.length > MAX_QUOTE_LINES) throw validationError('lines', 'INVALID');
  const seen = new Set<bigint>();
  return lines.map((line, i) => {
    if (line.productId == null)
      throw validationError(`lines.${i}.productId`, 'REQUIRED');
    if (seen.has(line.productId))
      throw validationError(`lines.${i}.productId`, 'INVALID');
    seen.add(line.productId);
    if (line.qty == null || line.qty === '')
      throw validationError(`lines.${i}.qty`, 'REQUIRED');
    const text = String(line.qty).trim();
    if (!QTY.test(text) || Number(text) <= 0)
      throw validationError(`lines.${i}.qty`, 'INVALID');
    return { productId: line.productId, qty: new Prisma.Decimal(text) };
  });
}

export interface LineAmounts {
  unitPriceUsd: Prisma.Decimal;
  unitPriceVes: Prisma.Decimal;
  subtotalUsd: Prisma.Decimal;
  subtotalVes: Prisma.Decimal;
}

/**
 * Frozen amounts of a line. VES comes from USD with the quoted rate, 2 decimals, ROUND_HALF_UP, as in
 * GC-02: the unit price in VES is unit USD × rate; the subtotal in VES is subtotal USD × rate.
 */
export function lineAmounts(
  unitUsd: Prisma.Decimal,
  qty: Prisma.Decimal,
  rate: Prisma.Decimal,
): LineAmounts {
  const unitPriceUsd = money(unitUsd);
  const subtotalUsd = money(unitPriceUsd.mul(qty));
  return {
    unitPriceUsd,
    unitPriceVes: money(unitPriceUsd.mul(rate)),
    subtotalUsd,
    subtotalVes: money(subtotalUsd.mul(rate)),
  };
}

/** Totals of the quotation. No discounts or taxes yet: total = subtotal. */
export function quoteTotals(lines: readonly LineAmounts[]) {
  const subtotalUsd = lines.reduce(
    (sum, l) => sum.plus(l.subtotalUsd),
    new Prisma.Decimal(0),
  );
  const totalVes = lines.reduce(
    (sum, l) => sum.plus(l.subtotalVes),
    new Prisma.Decimal(0),
  );
  return { subtotalUsd, totalUsd: subtotalUsd, totalVes };
}

/** End of validity: now plus QUOTE_VALIDITY_DAYS days. */
export function validUntil(now: Date, days: number): Date {
  return new Date(now.getTime() + days * DAY_MS);
}

/** A quotation can be converted strictly before its valid_until. */
export function isExpired(validUntilAt: Date | null, now: Date): boolean {
  return validUntilAt !== null && validUntilAt.getTime() <= now.getTime();
}

/** Sale number from the database sequence: V-000123. A quotation keeps it when it becomes an order. */
export function saleNumber(sequence: bigint): string {
  return `V-${sequence.toString().padStart(6, '0')}`;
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
  return money(usd);
}

// ---- Counter sales (GC-03) ----

const AMOUNT = /^\d{1,16}(\.\d{1,2})?$/;

export interface CounterPaymentInput {
  publicId?: string | null;
  orderPublicId?: string | null;
  paymentMethodId?: bigint | null;
  referenceNumber?: string | null;
  amountOriginal?: string | null;
}

export interface CounterPaymentFields {
  publicId: string;
  orderPublicId: string;
  paymentMethodId: bigint;
  referenceNumber: string | null;
  amountOriginal: Prisma.Decimal;
}

/**
 * A payment collected at the till: amount above 0 with up to 2 decimals in the method's currency
 * and, for electronic methods, the reference (RN-06). The rate never comes from the client.
 */
export function counterPaymentFields(
  input: CounterPaymentInput,
  requiresReference: boolean,
): CounterPaymentFields {
  if (!input.publicId) throw validationError('publicId', 'REQUIRED');
  if (!input.orderPublicId) throw validationError('orderPublicId', 'REQUIRED');
  if (input.paymentMethodId == null)
    throw validationError('paymentMethodId', 'REQUIRED');
  const amount = input.amountOriginal?.trim();
  if (!amount) throw validationError('amountOriginal', 'REQUIRED');
  if (!AMOUNT.test(amount) || new Prisma.Decimal(amount).lte(0))
    throw validationError('amountOriginal', 'INVALID');
  const reference = input.referenceNumber?.trim() || null;
  if (reference && reference.length > 100)
    throw validationError('referenceNumber', 'INVALID');
  if (requiresReference && !reference)
    throw validationError('referenceNumber', 'REQUIRED');
  return {
    publicId: input.publicId,
    orderPublicId: input.orderPublicId,
    paymentMethodId: input.paymentMethodId,
    referenceNumber: reference,
    amountOriginal: new Prisma.Decimal(amount),
  };
}

/** Sum of the USD applied by the payments against the order total, to the cent. */
export function paymentBalance(
  totalUsd: Prisma.Decimal | string,
  applied: ReadonlyArray<Prisma.Decimal | string>,
) {
  const total = money(new Prisma.Decimal(totalUsd));
  const paid = money(
    applied.reduce<Prisma.Decimal>(
      (sum, a) => sum.plus(a),
      new Prisma.Decimal(0),
    ),
  );
  return {
    total,
    paid,
    pending: total.minus(paid),
    exact: paid.equals(total),
  };
}

/** Receipt number from the database sequence: FC-000123. */
export function invoiceNumber(sequence: bigint): string {
  return `FC-${sequence.toString().padStart(6, '0')}`;
}

/** Caracas has no daylight saving time: UTC-4 all year. */
const CARACAS_OFFSET_MS = 4 * 3_600_000;

/** The calendar day in Caracas of an instant, as a date without time (midnight UTC, a @db.Date). */
export function caracasDay(at: Date): Date {
  const local = new Date(at.getTime() - CARACAS_OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()),
  );
}
