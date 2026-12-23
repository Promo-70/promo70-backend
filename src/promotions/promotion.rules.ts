import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { decimal, optionalText, requiredText } from '../common/input.js';
import { validationError } from '../common/validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';

export interface ValidatedPromotionCreate {
  name: string;
  description: string | null;
  startDate: Date;
  endDate: Date;
  isActive: boolean;
}

/** Checks whether a promotion is active and within its inclusive date range at `now`. */
export function isPromotionActiveAt(
  promo: { isActive: boolean; startDate: Date; endDate: Date },
  now: Date,
): boolean {
  return (
    promo.isActive &&
    promo.startDate.getTime() <= now.getTime() &&
    promo.endDate.getTime() >= now.getTime()
  );
}

/** Validates that `endDate` is strictly after `startDate` (SC-03 RT-02). */
export function validatePromotionDates(startDate: Date, endDate: Date): void {
  if (!(startDate instanceof Date) || Number.isNaN(startDate.getTime())) {
    throw validationError('startDate', 'INVALID');
  }
  if (!(endDate instanceof Date) || Number.isNaN(endDate.getTime())) {
    throw validationError('endDate', 'INVALID');
  }
  if (endDate.getTime() <= startDate.getTime()) {
    throw new GraphQLError(t('errors.promotions.endDateBeforeStart'), {
      extensions: {
        code: 'VAL-001',
        details: { field: 'endDate', reason: 'INVALID' },
      },
    });
  }
}

/** Caracas has no daylight saving time: UTC-4 all year. */
const CARACAS_OFFSET_MS = 4 * 3_600_000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Parses a promotion boundary. A date without time (YYYY-MM-DD) is a calendar day in Caracas: the start
 * is 00:00 and the end 23:59:59.999 of that day. A date-time must carry its offset (Z or ±hh:mm).
 */
export function promotionDate(
  field: 'startDate' | 'endDate',
  raw: string | Date | null | undefined,
): Date {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) {
    throw validationError(field, 'REQUIRED');
  }
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) throw validationError(field, 'INVALID');
    return raw;
  }
  const text = raw.trim();
  const day = DATE_ONLY.exec(text);
  if (day) {
    const [y, m, d] = [Number(day[1]), Number(day[2]), Number(day[3])];
    const midnightUtc = Date.UTC(y, m - 1, d);
    const check = new Date(midnightUtc);
    if (
      check.getUTCFullYear() !== y ||
      check.getUTCMonth() !== m - 1 ||
      check.getUTCDate() !== d
    ) {
      throw validationError(field, 'INVALID');
    }
    const startOfDay = midnightUtc + CARACAS_OFFSET_MS;
    return new Date(
      field === 'startDate' ? startOfDay : startOfDay + 86_400_000 - 1,
    );
  }
  const at = DATE_TIME.test(text) ? new Date(text) : null;
  if (!at || Number.isNaN(at.getTime()))
    throw validationError(field, 'INVALID');
  return at;
}

export function validateCreatePromotion(input: {
  name?: string | null;
  description?: string | null;
  startDate?: string | Date | null;
  endDate?: string | Date | null;
  isActive?: boolean | null;
}): ValidatedPromotionCreate {
  const name = requiredText('name', input.name, 150);
  const description =
    optionalText('description', input.description, 2000) ?? null;
  const startDate = promotionDate('startDate', input.startDate);
  const endDate = promotionDate('endDate', input.endDate);
  validatePromotionDates(startDate, endDate);
  return {
    name,
    description,
    startDate,
    endDate,
    isActive: input.isActive ?? true,
  };
}

/**
 * Discount of a promotional price against the product's current USD price, or null when the line no
 * longer shows a discount (price 0 or less, or the promotional price is not lower). Never throws:
 * the public query skips stale lines instead of failing (SC-03).
 */
export function currentDiscount(
  promotionalPriceUsd: Prisma.Decimal | string,
  currentPriceUsd: Prisma.Decimal | string | null | undefined,
): Prisma.Decimal | null {
  if (currentPriceUsd == null) return null;
  const promo = new Prisma.Decimal(promotionalPriceUsd);
  const current = new Prisma.Decimal(currentPriceUsd);
  if (current.lte(0) || promo.lte(0) || promo.gte(current)) return null;
  return current
    .minus(promo)
    .div(current)
    .mul(100)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/**
 * Validates `promotionalPriceUsd` (2 decimals, > 0, strictly lower than `originalPriceUsd`)
 * and calculates `discountPercentage` server-side with `Prisma.Decimal` (SC-03 RT-02).
 */
export function calculatePromotionalLine(
  rawPromotionalPriceUsd: string | null | undefined,
  originalPriceUsd: Prisma.Decimal | string | null | undefined,
): { promotionalPriceUsd: Prisma.Decimal; discountPercentage: Prisma.Decimal } {
  if (rawPromotionalPriceUsd == null || !rawPromotionalPriceUsd.trim()) {
    throw validationError('promotionalPriceUsd', 'REQUIRED');
  }
  const normalized = decimal('promotionalPriceUsd', rawPromotionalPriceUsd, {
    precision: 18,
    scale: 2,
    greaterThan: 0,
  });

  if (originalPriceUsd == null) {
    throw new GraphQLError(t('errors.promotions.inactiveProduct'), {
      extensions: {
        code: 'VAL-001',
        details: { field: 'productId', reason: 'INVALID' },
      },
    });
  }

  const promo = new Prisma.Decimal(normalized);
  const original =
    originalPriceUsd instanceof Prisma.Decimal
      ? originalPriceUsd
      : new Prisma.Decimal(originalPriceUsd);

  if (original.lte(0) || promo.gte(original)) {
    throw new GraphQLError(t('errors.promotions.priceNotLower'), {
      extensions: {
        code: 'VAL-001',
        details: { field: 'promotionalPriceUsd', reason: 'INVALID' },
      },
    });
  }

  const discountPercentage = original
    .minus(promo)
    .div(original)
    .mul(100)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  return { promotionalPriceUsd: promo, discountPercentage };
}

/** Converts a USD amount to VES using `ROUND_HALF_UP` to 2 decimals, or `null` when no rate exists (RT-03). */
export function toVesAmount(
  usd: Prisma.Decimal | string,
  rateValue: Prisma.Decimal | string | null | undefined,
): string | null {
  if (rateValue == null) return null;
  const usdDec = usd instanceof Prisma.Decimal ? usd : new Prisma.Decimal(usd);
  const rateDec =
    rateValue instanceof Prisma.Decimal
      ? rateValue
      : new Prisma.Decimal(rateValue);
  return usdDec
    .mul(rateDec)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
    .toFixed(2);
}
