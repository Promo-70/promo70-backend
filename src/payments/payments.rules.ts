import { Prisma } from '../generated/prisma/client.js';
import { validationError } from '../common/validation-error.js';
import { caracasDay } from '../sales/sales.rules.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY_RE = /^\d{1,16}(\.\d{1,2})?$/;
const MAX_FUTURE_MS = 5 * 60_000;

export type DecimalInput = Prisma.Decimal | string | number;

/** Whether the payment method requires a bank/transfer reference (RN-06). */
export function requiresReference(method: {
  requiresReference: boolean;
}): boolean {
  return method.requiresReference;
}

/** Whether a sale can receive a customer-reported credit payment (RF-04b). */
export function isReportable(sale: {
  isCreditSale: boolean;
  status: string;
  balanceDueUsd: DecimalInput;
}): boolean {
  if (!sale.isCreditSale || sale.status !== 'CONFIRMED') return false;
  return new Prisma.Decimal(sale.balanceDueUsd).gt(0);
}

/**
 * Computes the USD equivalent of `amountOriginal` using Prisma.Decimal (ROUND_HALF_UP to 2 decimals).
 * Supports 6-decimal VES exchange rates (AF-02 RT-04).
 */
export function usdEquivalent(
  amountOriginal: DecimalInput,
  isBaseCurrency: boolean,
  rateValue: DecimalInput,
): Prisma.Decimal {
  const amount = new Prisma.Decimal(amountOriginal);
  if (isBaseCurrency) {
    return amount.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  }
  const rate = new Prisma.Decimal(rateValue);
  if (!rate.isFinite() || rate.lte(0)) {
    throw validationError('rateValue', 'INVALID');
  }
  return amount.div(rate).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** Whether an open credit order is past its due date in Caracas time. */
export function isOverdue(
  dueDate: Date | null | undefined,
  balanceDueUsd: DecimalInput,
  now: Date,
): boolean {
  if (!dueDate) return false;
  if (new Prisma.Decimal(balanceDueUsd).lte(0)) return false;
  const today = caracasDay(now);
  return today.getTime() > dueDate.getTime();
}

export function parseUuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw validationError(field, 'REQUIRED');
  }
  const clean = value.trim();
  if (!UUID_RE.test(clean)) throw validationError(field, 'INVALID');
  return clean;
}

export function parsePaymentAmount(raw: unknown): Prisma.Decimal {
  if (raw === undefined || raw === null || raw === '') {
    throw validationError('amountOriginal', 'REQUIRED');
  }
  const text = String(raw).trim();
  if (!MONEY_RE.test(text)) throw validationError('amountOriginal', 'INVALID');
  const dec = new Prisma.Decimal(text);
  if (!dec.isFinite() || dec.lte(0)) {
    throw validationError('amountOriginal', 'INVALID');
  }
  return dec;
}

export function parsePaymentDescription(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('description', 'REQUIRED');
  }
  const clean = raw.trim();
  if (clean.length > 500) throw validationError('description', 'INVALID');
  return clean;
}

export function parsePaymentReference(
  raw: unknown,
  required: boolean,
): string | null {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (!clean) {
    if (required) throw validationError('referenceNumber', 'REQUIRED');
    return null;
  }
  if (clean.length > 100) throw validationError('referenceNumber', 'INVALID');
  return clean;
}

export function parsePaymentDate(raw: unknown, now: Date): Date {
  if (raw === undefined || raw === null) {
    throw validationError('paymentDate', 'REQUIRED');
  }
  const date = raw instanceof Date ? raw : new Date(String(raw));
  if (Number.isNaN(date.getTime())) {
    throw validationError('paymentDate', 'INVALID');
  }
  if (date.getTime() - now.getTime() > MAX_FUTURE_MS) {
    throw validationError('paymentDate', 'INVALID');
  }
  return date;
}

export function parseOptionalReceiptUrl(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw validationError('receiptImageUrl', 'INVALID');
  const clean = raw.trim();
  if (!clean) return null;
  if (!/^https?:\/\/[^\s/]+/i.test(clean) || clean.length > 1000) {
    throw validationError('receiptImageUrl', 'INVALID');
  }
  return clean;
}

export type VerifyEligibility =
  | { ok: true }
  | { ok: false; reason: 'ALREADY_PROCESSED' | 'SAME_USER' };

/**
 * Pure rule (AF-03 RT-01 / RF-01 / RF-07): only REPORTED payments can be verified,
 * and the user who reported the payment cannot verify it.
 */
export function canVerify(
  payment: { status: string; reportedBy: bigint | null },
  verifierUserId: bigint,
): VerifyEligibility {
  if (payment.status !== 'REPORTED') {
    return { ok: false, reason: 'ALREADY_PROCESSED' };
  }
  if (payment.reportedBy !== null && payment.reportedBy === verifierUserId) {
    return { ok: false, reason: 'SAME_USER' };
  }
  return { ok: true };
}

export interface BalanceApplication {
  appliedUsd: Prisma.Decimal;
  newSaleBalanceUsd: Prisma.Decimal;
  excessUsd: Prisma.Decimal;
}

/**
 * Pure rule (AF-03 RT-01 / RF-03 / RF-04): applies a verified USD payment amount against
 * the sale's open balance using Prisma.Decimal, never letting the balance go negative.
 */
export function applyToBalance(
  saleBalanceUsd: DecimalInput,
  paymentUsd: DecimalInput,
): BalanceApplication {
  const balance = new Prisma.Decimal(saleBalanceUsd).toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP,
  );
  const amount = new Prisma.Decimal(paymentUsd).toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP,
  );
  const appliedUsd = Prisma.Decimal.min(balance, amount);
  const newSaleBalanceUsd = Prisma.Decimal.max(
    balance.minus(appliedUsd),
    new Prisma.Decimal(0),
  );
  const excessUsd = Prisma.Decimal.max(
    amount.minus(appliedUsd),
    new Prisma.Decimal(0),
  );
  return { appliedUsd, newSaleBalanceUsd, excessUsd };
}

export function parseRejectionReason(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('reason', 'REQUIRED');
  }
  const clean = raw.trim();
  if (clean.length > 500) throw validationError('reason', 'INVALID');
  return clean;
}
