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

/**
 * Hosts receipt images may be read from (AF-04): the file storage endpoints and the extra hosts of
 * RECEIPT_IMAGE_HOSTS (comma-separated host names, or URLs, e.g. the public bucket domain or CDN).
 */
export function receiptImageHosts(
  values: ReadonlyArray<string | null | undefined>,
): Set<string> {
  const hosts = new Set<string>();
  for (const value of values) {
    for (const part of (value ?? '').split(',')) {
      const entry = part.trim().toLowerCase();
      if (!entry) continue;
      try {
        hosts.add(
          /^https?:\/\//.test(entry) ? new URL(entry).host : new URL(`http://${entry}`).host,
        );
      } catch {
        // A malformed entry allows nothing.
      }
    }
  }
  return hosts;
}

/**
 * Hosts receipt images may be stored on and read from (AF-02 RF-02, AF-04): RECEIPT_IMAGE_HOSTS and
 * the storage address clients are given. That is STORAGE_PUBLIC_ENDPOINT when it is set (then
 * STORAGE_ENDPOINT is the API's own, possibly internal, address and is not allowed), otherwise
 * STORAGE_ENDPOINT, the same rule the upload URL signer follows (storage.options.ts).
 */
export function configuredReceiptHosts(env: {
  RECEIPT_IMAGE_HOSTS?: string | null;
  STORAGE_PUBLIC_ENDPOINT?: string | null;
  STORAGE_ENDPOINT?: string | null;
}): Set<string> {
  const publicEndpoint = env.STORAGE_PUBLIC_ENDPOINT?.trim();
  return receiptImageHosts([
    env.RECEIPT_IMAGE_HOSTS,
    publicEndpoint ? publicEndpoint : env.STORAGE_ENDPOINT,
  ]);
}

/**
 * Whether a receipt image URL points at one of the allowed hosts (host and port), over http(s) and
 * without credentials. Anything else is refused so the extraction gateway is never sent to an
 * arbitrary or internal address (SSRF).
 */
export function isAllowedReceiptUrl(
  raw: string,
  allowedHosts: ReadonlySet<string>,
): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  if (url.username || url.password) return false;
  return allowedHosts.has(url.host.toLowerCase());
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

export interface ValidatedReceiptExtraction {
  readable: true;
  amount: string | null;
  date: string | null;
  reference: string | null;
  confidence: {
    amount: number | null;
    date: number | null;
    reference: number | null;
  } | null;
}

function parseConfidence(value: unknown): number | null | 'INVALID' {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    return 'INVALID';
  }
  return value;
}

/**
 * Validates raw AI gateway extraction output (AF-04 RT-04).
 * Returns `null` when unreadable or malformed so the caller degrades safely to manual entry.
 */
export function validateExtractionResponse(
  raw: unknown,
): ValidatedReceiptExtraction | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.readable !== true) return null;

  let amount: string | null = null;
  if (rec.amount !== undefined && rec.amount !== null && rec.amount !== '') {
    const text = String(rec.amount).trim();
    if (!MONEY_RE.test(text)) return null;
    const dec = new Prisma.Decimal(text);
    if (!dec.isFinite() || dec.lte(0)) return null;
    amount = dec.toFixed(2);
  }

  let date: string | null = null;
  if (rec.date !== undefined && rec.date !== null && rec.date !== '') {
    const parsed = new Date(String(rec.date));
    if (Number.isNaN(parsed.getTime())) return null;
    date = parsed.toISOString();
  }

  let reference: string | null = null;
  if (
    rec.reference !== undefined &&
    rec.reference !== null &&
    rec.reference !== ''
  ) {
    if (typeof rec.reference !== 'string') return null;
    const clean = rec.reference.trim();
    if (!clean || clean.length > 100) return null;
    reference = clean;
  }

  if (amount === null && date === null && reference === null) return null;

  let confidence: ValidatedReceiptExtraction['confidence'] = null;
  if (rec.confidence !== undefined && rec.confidence !== null) {
    if (typeof rec.confidence !== 'object' || Array.isArray(rec.confidence)) {
      return null;
    }
    const c = rec.confidence as Record<string, unknown>;
    const ca = parseConfidence(c.amount);
    const cd = parseConfidence(c.date);
    const cr = parseConfidence(c.reference);
    if (ca === 'INVALID' || cd === 'INVALID' || cr === 'INVALID') return null;
    confidence = { amount: ca, date: cd, reference: cr };
  }

  return { readable: true, amount, date, reference, confidence };
}

/**
 * Compares the final human-confirmed payment fields against `Payment.aiExtraction` (AF-04 RF-05).
 */
export function computeExtractionDiscrepancies(
  aiExtraction: unknown,
  payment: {
    amountOriginal: DecimalInput;
    paymentDate: Date;
    referenceNumber: string | null;
  },
): string[] {
  const valid = validateExtractionResponse(aiExtraction);
  if (!valid) return [];
  const diffs: string[] = [];
  if (
    valid.amount &&
    !new Prisma.Decimal(payment.amountOriginal).equals(valid.amount)
  ) {
    diffs.push('amountOriginal');
  }
  if (valid.date) {
    const aiDay = caracasDay(new Date(valid.date)).toISOString().slice(0, 10);
    const payDay = caracasDay(payment.paymentDate).toISOString().slice(0, 10);
    if (aiDay !== payDay) diffs.push('paymentDate');
  }
  if (
    valid.reference &&
    (payment.referenceNumber ?? '').trim() !== valid.reference
  ) {
    diffs.push('referenceNumber');
  }
  return diffs;
}
