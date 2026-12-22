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
  return promo.isActive && promo.startDate.getTime() <= now.getTime() && promo.endDate.getTime() >= now.getTime();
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
      extensions: { code: 'VAL-001', details: { field: 'endDate', reason: 'INVALID' } },
    });
  }
}

export function validateCreatePromotion(input: {
  name?: string | null;
  description?: string | null;
  startDate?: Date | null;
  endDate?: Date | null;
  isActive?: boolean | null;
}): ValidatedPromotionCreate {
  const name = requiredText('name', input.name, 150);
  const description = optionalText('description', input.description, 2000) ?? null;
  if (!input.startDate) throw validationError('startDate', 'REQUIRED');
  if (!input.endDate) throw validationError('endDate', 'REQUIRED');
  const startDate = input.startDate instanceof Date ? input.startDate : new Date(input.startDate);
  const endDate = input.endDate instanceof Date ? input.endDate : new Date(input.endDate);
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
      extensions: { code: 'VAL-001', details: { field: 'productId', reason: 'INVALID' } },
    });
  }

  const promo = new Prisma.Decimal(normalized);
  const original =
    originalPriceUsd instanceof Prisma.Decimal
      ? originalPriceUsd
      : new Prisma.Decimal(originalPriceUsd);

  if (original.lte(0) || promo.gte(original)) {
    throw new GraphQLError(t('errors.promotions.priceNotLower'), {
      extensions: { code: 'VAL-001', details: { field: 'promotionalPriceUsd', reason: 'INVALID' } },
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
  const rateDec = rateValue instanceof Prisma.Decimal ? rateValue : new Prisma.Decimal(rateValue);
  return usdDec.mul(rateDec).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
}
