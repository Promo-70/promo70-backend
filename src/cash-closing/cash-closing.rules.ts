import { Prisma } from '../generated/prisma/client.js';
import { validationError } from '../common/validation-error.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY_RE = /^\d{1,16}(\.\d{1,2})?$/;

export type DecimalInput = Prisma.Decimal | string | number;

export interface VerifiedSessionPayment {
  paymentMethodId: bigint;
  paymentMethodCode: string;
  paymentMethodName: string;
  currencyId: bigint;
  currencyCode: string;
  amountOriginal: DecimalInput;
}

export interface ExpectedBucket {
  paymentMethodId: bigint;
  paymentMethodCode: string;
  paymentMethodName: string;
  currencyId: bigint;
  currencyCode: string;
  expectedAmount: Prisma.Decimal;
}

export function bucketKey(
  paymentMethodCode: string,
  currencyCode: string,
): string {
  return `${paymentMethodCode.trim().toUpperCase()}::${currencyCode.trim().toUpperCase()}`;
}

/**
 * Pure rule (AF-05 RT-03 / RN-20): groups VERIFIED session payments by `(paymentMethodCode, currencyCode)`
 * summing `amountOriginal` with `Prisma.Decimal`. Never sums different currencies together.
 */
export function expectedByCurrencyAndMethod(
  payments: ReadonlyArray<VerifiedSessionPayment>,
): ExpectedBucket[] {
  const map = new Map<string, ExpectedBucket>();
  for (const p of payments) {
    const methodCode = p.paymentMethodCode.trim().toUpperCase();
    const currCode = p.currencyCode.trim().toUpperCase();
    const key = bucketKey(methodCode, currCode);
    const amount = new Prisma.Decimal(p.amountOriginal);
    const existing = map.get(key);
    if (existing) {
      existing.expectedAmount = existing.expectedAmount.plus(amount);
    } else {
      map.set(key, {
        paymentMethodId: p.paymentMethodId,
        paymentMethodCode: methodCode,
        paymentMethodName: p.paymentMethodName,
        currencyId: p.currencyId,
        currencyCode: currCode,
        expectedAmount: amount,
      });
    }
  }
  return [...map.values()]
    .map((b) => ({
      ...b,
      expectedAmount: b.expectedAmount.toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      ),
    }))
    .sort((a, b) =>
      a.currencyCode !== b.currencyCode
        ? a.currencyCode.localeCompare(b.currencyCode)
        : a.paymentMethodCode.localeCompare(b.paymentMethodCode),
    );
}

/** Pure rule (AF-05 RT-03): differenceAmount = countedAmount - expectedAmount (positive = surplus, negative = shortage). */
export function difference(
  counted: DecimalInput,
  expected: DecimalInput,
): Prisma.Decimal {
  return new Prisma.Decimal(counted)
    .minus(new Prisma.Decimal(expected))
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Pure rule (AF-05 RT-03): returns true when |diff| > tolerance.
 * Exact tolerance (|diff| == tolerance) does NOT exceed; 0.01 above DOES exceed.
 */
export function exceedsTolerance(
  diff: DecimalInput,
  tolerance: DecimalInput,
): boolean {
  return new Prisma.Decimal(diff).abs().gt(new Prisma.Decimal(tolerance));
}

export function assertSessionUuid(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('posSessionPublicId', 'REQUIRED');
  }
  const clean = raw.trim();
  if (!UUID_RE.test(clean)) {
    throw validationError('posSessionPublicId', 'INVALID');
  }
  return clean;
}

export function parseCountedAmount(raw: unknown): Prisma.Decimal {
  if (raw === undefined || raw === null || raw === '') {
    throw validationError('countedAmount', 'REQUIRED');
  }
  const text = String(raw).trim();
  if (!MONEY_RE.test(text)) throw validationError('countedAmount', 'INVALID');
  const dec = new Prisma.Decimal(text);
  if (!dec.isFinite() || dec.lt(0)) {
    throw validationError('countedAmount', 'INVALID');
  }
  return dec.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function parseAuthorizationReason(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('reason', 'REQUIRED');
  }
  const clean = raw.trim();
  if (clean.length > 500) throw validationError('reason', 'INVALID');
  return clean;
}
