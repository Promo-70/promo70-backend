import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { validationError } from '../common/validation-error.js';
import { caracasDay } from '../sales/sales.rules.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONEY_RE = /^\d{1,16}(\.\d{1,2})?$/;

export type DecimalInput = Prisma.Decimal | string | number;

export interface LimitCheckResult {
  exceeded: boolean;
  limitUsd: Prisma.Decimal;
  balanceUsd: Prisma.Decimal;
  totalUsd: Prisma.Decimal;
  projectedUsd: Prisma.Decimal;
  excessUsd: Prisma.Decimal;
  availableUsd: Prisma.Decimal;
}

export function assertUuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw validationError(field, 'REQUIRED');
  }
  const clean = value.trim();
  if (!UUID_RE.test(clean)) throw validationError(field, 'INVALID');
  return clean;
}

export function parseCreditLimit(
  raw: unknown,
  field = 'creditLimitUsd',
): Prisma.Decimal {
  if (raw === undefined || raw === null || raw === '') {
    throw validationError(field, 'REQUIRED');
  }
  const text = String(raw).trim();
  if (!MONEY_RE.test(text)) throw validationError(field, 'INVALID');
  const dec = new Prisma.Decimal(text);
  if (!dec.isFinite() || dec.lt(0)) throw validationError(field, 'INVALID');
  return dec;
}

export function parseMandatoryReason(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('reason', 'REQUIRED');
  }
  const clean = raw.trim();
  if (clean.length > 500) throw validationError('reason', 'INVALID');
  return clean;
}

/**
 * Pure check (AF-01 RT-03): compares `balance + total` against `limit` using Prisma.Decimal.
 * Exact limit (`balance + total == limit`) is within limit; even 0.01 above exceeds it.
 */
export function exceedsLimit(
  balance: DecimalInput,
  total: DecimalInput,
  limit: DecimalInput,
): LimitCheckResult {
  const balanceUsd = new Prisma.Decimal(balance);
  const totalUsd = new Prisma.Decimal(total);
  const limitUsd = new Prisma.Decimal(limit);
  const projectedUsd = balanceUsd.plus(totalUsd);
  const exceeded = projectedUsd.gt(limitUsd);
  const excessUsd = exceeded
    ? projectedUsd.minus(limitUsd)
    : new Prisma.Decimal(0);
  const availableUsd = Prisma.Decimal.max(
    limitUsd.minus(balanceUsd),
    new Prisma.Decimal(0),
  );
  return {
    exceeded,
    limitUsd,
    balanceUsd,
    totalUsd,
    projectedUsd,
    excessUsd,
    availableUsd,
  };
}

/** Returns true when confirming the credit sale requires an explicit override decision. */
export function requiresOverride(
  balance: DecimalInput,
  total: DecimalInput,
  limit: DecimalInput,
): boolean {
  return exceedsLimit(balance, total, limit).exceeded;
}

/**
 * Computes the due date (`@db.Date` UTC midnight) from the Caracas calendar date of `baseDate`
 * plus the latest `daysDue` across the payment term's lines (AF-01 RF-02).
 */
export function computeDueDate(
  baseDate: Date,
  termLines: ReadonlyArray<{ daysDue: number }>,
): Date {
  if (termLines.length === 0) {
    throw new GraphQLError(t('errors.credit.noTerm'), {
      extensions: { code: 'FAILED_PRECONDITION' },
    });
  }
  const maxDays = maxDaysDue(termLines);
  const start = caracasDay(baseDate);
  const due = new Date(start.getTime());
  due.setUTCDate(due.getUTCDate() + maxDays);
  return due;
}

export function maxDaysDue(termLines: ReadonlyArray<{ daysDue: number }>): number {
  let max = 0;
  for (const line of termLines) {
    if (line.daysDue > max) max = line.daysDue;
  }
  return max;
}

export function creditLimitExceededError(
  check: LimitCheckResult,
  extra?: Record<string, unknown>,
): GraphQLError {
  const details = {
    limitUsd: check.limitUsd.toFixed(2),
    balanceUsd: check.balanceUsd.toFixed(2),
    excessUsd: check.excessUsd.toFixed(2),
    ...extra,
  };
  return new GraphQLError(
    t('errors.credit.limitExceeded', { args: details }),
    {
      extensions: {
        code: 'CREDIT_LIMIT_EXCEEDED',
        details,
      },
    },
  );
}
