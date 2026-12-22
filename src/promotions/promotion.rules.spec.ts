import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import {
  calculatePromotionalLine,
  isPromotionActiveAt,
  toVesAmount,
  validateCreatePromotion,
} from './promotion.rules.js';

describe('promotion.rules (SC-03)', () => {
  let i18n: I18nContext;

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  it('determines whether a promotion is active, expired, or withdrawn at a point in time', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    const start = new Date('2026-12-01T00:00:00Z');
    const end = new Date('2026-12-31T23:59:59Z');

    expect(isPromotionActiveAt({ isActive: true, startDate: start, endDate: end }, now)).toBe(true);
    expect(isPromotionActiveAt({ isActive: false, startDate: start, endDate: end }, now)).toBe(false);
    expect(
      isPromotionActiveAt(
        { isActive: true, startDate: start, endDate: new Date('2026-12-10T00:00:00Z') },
        now,
      ),
    ).toBe(false);
  });

  it('rejects endDate <= startDate with localized VAL-001 error', async () => {
    const d1 = new Date('2026-12-20T00:00:00Z');
    const d2 = new Date('2026-12-10T00:00:00Z');
    const err = await i18n.run('es', () =>
      Promise.resolve()
        .then(() => validateCreatePromotion({ name: 'Promo', startDate: d1, endDate: d2 }))
        .catch((e: unknown) => e),
    );
    expect(err).toBeInstanceOf(GraphQLError);
    expect((err as GraphQLError).extensions).toEqual({
      code: 'VAL-001',
      details: { field: 'endDate', reason: 'INVALID' },
    });
  });

  it('computes discountPercentage server-side and rejects invalid promotional prices', async () => {
    const line = calculatePromotionalLine('75.00', new Prisma.Decimal('100.00'));
    expect(line.promotionalPriceUsd.toFixed(2)).toBe('75.00');
    expect(line.discountPercentage.toFixed(2)).toBe('25.00');

    // Equal or higher than original price -> VAL-001
    for (const bad of ['100.00', '120.00', '0', '-5.00', '10.123']) {
      const err = await Promise.resolve()
        .then(() => calculatePromotionalLine(bad, new Prisma.Decimal('100.00')))
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(GraphQLError);
      expect((err as GraphQLError).extensions.code).toBe('VAL-001');
    }
  });

  it('converts USD to VES with ROUND_HALF_UP to 2 decimals and returns null when no rate exists', () => {
    expect(toVesAmount('10.00', new Prisma.Decimal('50.1255'))).toBe('501.26');
    expect(toVesAmount('10.00', null)).toBeNull();
  });
});
