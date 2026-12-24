import { Prisma } from '../generated/prisma/client.js';
import { validationError } from '../common/validation-error.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_REPORT_RANGE_DAYS = 366;

export type DecimalInput = Prisma.Decimal | string | number;

export interface ValidPeriod {
  from: Date;
  to: Date;
}

export interface CurrencyAmount {
  currencyCode: string;
  amount: string;
}

/**
 * Pure rule (AF-06 RT-03 / RT-04): validates `from <= to` and max span of 366 days.
 */
export function validatePeriod(period: {
  from: Date | string;
  to: Date | string;
}): ValidPeriod {
  const from =
    period.from instanceof Date ? period.from : new Date(period.from);
  const to = period.to instanceof Date ? period.to : new Date(period.to);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    throw validationError('period', 'INVALID');
  }
  if (from.getTime() > to.getTime()) {
    throw validationError('period', 'INVALID');
  }
  const maxMs = MAX_REPORT_RANGE_DAYS * 86_400_000;
  if (to.getTime() - from.getTime() > maxMs) {
    throw validationError('period', 'INVALID');
  }
  return { from, to };
}

/**
 * Pure rule (AF-06 RT-04): aggregates amounts strictly per currency code using Prisma.Decimal.
 * Never sums different currencies into a single number.
 */
export function groupByCurrency(
  entries: ReadonlyArray<{ currencyCode: string; amount: DecimalInput }>,
): CurrencyAmount[] {
  const map = new Map<string, Prisma.Decimal>();
  for (const entry of entries) {
    const code = entry.currencyCode.trim().toUpperCase();
    if (!code) continue;
    const prev = map.get(code) ?? new Prisma.Decimal(0);
    map.set(code, prev.plus(new Prisma.Decimal(entry.amount)));
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currencyCode, total]) => ({
      currencyCode,
      amount: total.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2),
    }));
}

export function assertSaleUuid(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('salePublicId', 'REQUIRED');
  }
  const clean = raw.trim();
  if (!UUID_RE.test(clean)) throw validationError('salePublicId', 'INVALID');
  return clean;
}
