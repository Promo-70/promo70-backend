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
  /** Tax percentage applied, e.g. 16 (0 = exempt) */
  taxPct: Prisma.Decimal;
  taxAmountUsd: Prisma.Decimal;
  taxAmountVes: Prisma.Decimal;
  /** subtotalUsd + taxAmountUsd */
  totalUsd: Prisma.Decimal;
  /** subtotalVes + taxAmountVes */
  totalVes: Prisma.Decimal;
}

/**
 * Frozen amounts of a line. VES comes from USD with the quoted rate, 2 decimals, ROUND_HALF_UP, as in
 * GC-02: the unit price in VES is unit USD × rate; the subtotal in VES is subtotal USD × rate.
 * The price is before tax (v2.8): the tax is subtotal USD × taxPct / 100, 2 decimals ROUND_HALF_UP,
 * added on top, and its VES amount is tax USD × rate.
 */
export function lineAmounts(
  unitUsd: Prisma.Decimal,
  qty: Prisma.Decimal,
  rate: Prisma.Decimal,
  taxPct: Prisma.Decimal | string = '0',
): LineAmounts {
  const unitPriceUsd = money(unitUsd);
  const subtotalUsd = money(unitPriceUsd.mul(qty));
  const subtotalVes = money(subtotalUsd.mul(rate));
  const pct = new Prisma.Decimal(taxPct);
  if (pct.lt(0)) throw new RangeError('taxPct must not be negative');
  const taxAmountUsd = money(subtotalUsd.mul(pct).div(100));
  const taxAmountVes = money(taxAmountUsd.mul(rate));
  return {
    unitPriceUsd,
    unitPriceVes: money(unitPriceUsd.mul(rate)),
    subtotalUsd,
    subtotalVes,
    taxPct: pct,
    taxAmountUsd,
    taxAmountVes,
    totalUsd: subtotalUsd.plus(taxAmountUsd),
    totalVes: subtotalVes.plus(taxAmountVes),
  };
}

/** Totals of the quotation: subtotal plus taxes, in USD and VES. No discounts yet. */
export function quoteTotals(lines: readonly LineAmounts[]) {
  const sum = (pick: (l: LineAmounts) => Prisma.Decimal) =>
    lines.reduce((total, l) => total.plus(pick(l)), new Prisma.Decimal(0));
  const subtotalUsd = sum((l) => l.subtotalUsd);
  const taxTotalUsd = sum((l) => l.taxAmountUsd);
  return {
    subtotalUsd,
    taxTotalUsd,
    taxTotalVes: sum((l) => l.taxAmountVes),
    totalUsd: subtotalUsd.plus(taxTotalUsd),
    totalVes: sum((l) => l.totalVes),
  };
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

/** Credit note number (NC), from the same sequence as the receipts. */
export function creditNoteNumber(sequence: bigint): string {
  return `NC-${sequence.toString().padStart(6, '0')}`;
}

export type AnnulDecision = 'ANNUL' | 'ALREADY_CANCELLED' | 'NOT_CONFIRMED';

/**
 * Whether a sale can be annulled (GC-10): only a CONFIRMED one. A cancelled one is returned as it
 * is; a QUOTATION is cancelled with cancelQuote, not annulled.
 */
export function canAnnul(sale: { status: string }): AnnulDecision {
  if (sale.status === 'CANCELLED') return 'ALREADY_CANCELLED';
  return sale.status === 'CONFIRMED' ? 'ANNUL' : 'NOT_CONFIRMED';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Input of an annulment: a reason (up to 500 characters) and the credit note's UUID. */
export function annulmentInput(input: {
  reason?: string | null;
  creditNotePublicId?: string | null;
}): { reason: string; creditNotePublicId: string } {
  const reason = input.reason?.trim() ?? '';
  if (!reason) throw validationError('reason', 'REQUIRED');
  if (reason.length > 500) throw validationError('reason', 'INVALID');
  const id = input.creditNotePublicId?.trim() ?? '';
  if (!id) throw validationError('creditNotePublicId', 'REQUIRED');
  if (!UUID.test(id)) throw validationError('creditNotePublicId', 'INVALID');
  return { reason, creditNotePublicId: id.toLowerCase() };
}

export interface CreditLine {
  productId: bigint;
  qty: string;
  unitPriceUsd: string;
  subtotalUsd: string;
  taxAmountUsd: string;
  totalUsd: string;
}

/**
 * Lines of a credit note for `amountUsd` of a receipt: the receipt's lines when it covers all of
 * it, or each line's amounts in proportion (same quantity and unit price, the last line takes the
 * rounding) when only part was collected. Never more than the receipt.
 */
export function creditNoteLines(
  receipt: readonly CreditLine[],
  receiptTotalUsd: string,
  amountUsd: string,
): { lines: CreditLine[]; totalUsd: string } {
  const total = new Prisma.Decimal(receiptTotalUsd);
  const amount = Prisma.Decimal.min(new Prisma.Decimal(amountUsd), total);
  if (amount.gte(total) || total.lte(0))
    return {
      lines: receipt.map((l) => ({ ...l })),
      totalUsd: total.toFixed(2),
    };
  const factor = amount.div(total);
  let left = amount;
  const lines = receipt.map((line, index) => {
    const last = index === receipt.length - 1;
    const lineTotal = last
      ? left
      : new Prisma.Decimal(line.totalUsd).mul(factor).toDecimalPlaces(2);
    left = left.minus(lineTotal);
    const tax = new Prisma.Decimal(line.taxAmountUsd)
      .mul(factor)
      .toDecimalPlaces(2);
    return {
      ...line,
      subtotalUsd: lineTotal.minus(tax).toFixed(2),
      taxAmountUsd: tax.toFixed(2),
      totalUsd: lineTotal.toFixed(2),
    };
  });
  return { lines, totalUsd: amount.toFixed(2) };
}
