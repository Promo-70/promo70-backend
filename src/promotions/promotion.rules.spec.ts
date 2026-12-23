import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import {
  calculatePromotionalLine,
  currentDiscount,
  isPromotionActiveAt,
  promotionDate,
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

    expect(
      isPromotionActiveAt(
        { isActive: true, startDate: start, endDate: end },
        now,
      ),
    ).toBe(true);
    expect(
      isPromotionActiveAt(
        { isActive: false, startDate: start, endDate: end },
        now,
      ),
    ).toBe(false);
    expect(
      isPromotionActiveAt(
        {
          isActive: true,
          startDate: start,
          endDate: new Date('2026-12-10T00:00:00Z'),
        },
        now,
      ),
    ).toBe(false);
  });

  it('rejects endDate <= startDate with localized VAL-001 error', async () => {
    const d1 = new Date('2026-12-20T00:00:00Z');
    const d2 = new Date('2026-12-10T00:00:00Z');
    const err = await i18n.run('es', () =>
      Promise.resolve()
        .then(() =>
          validateCreatePromotion({
            name: 'Promo',
            startDate: d1,
            endDate: d2,
          }),
        )
        .catch((e: unknown) => e),
    );
    expect(err).toBeInstanceOf(GraphQLError);
    expect((err as GraphQLError).extensions).toEqual({
      code: 'VAL-001',
      details: { field: 'endDate', reason: 'INVALID' },
    });
  });

  it('computes discountPercentage server-side and rejects invalid promotional prices', async () => {
    const line = calculatePromotionalLine(
      '75.00',
      new Prisma.Decimal('100.00'),
    );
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

  it('a date without time is a whole calendar day in Caracas (UTC-4)', () => {
    expect(promotionDate('startDate', '2026-12-24').toISOString()).toBe(
      '2026-12-24T04:00:00.000Z',
    );
    expect(promotionDate('endDate', '2026-12-24').toISOString()).toBe(
      '2026-12-25T03:59:59.999Z',
    );
    // Month and year boundaries
    expect(promotionDate('endDate', '2026-12-31').toISOString()).toBe(
      '2027-01-01T03:59:59.999Z',
    );
    const created = validateCreatePromotion({
      name: 'Navidad',
      startDate: '2026-12-24',
      endDate: '2026-12-24',
    });
    expect(created.startDate.toISOString()).toBe('2026-12-24T04:00:00.000Z');
    expect(created.endDate.toISOString()).toBe('2026-12-25T03:59:59.999Z');
  });

  it('a date-time keeps its instant; one without offset or an impossible day is VAL-001', () => {
    expect(
      promotionDate('startDate', '2026-12-24T10:00:00-04:00').toISOString(),
    ).toBe('2026-12-24T14:00:00.000Z');
    expect(
      promotionDate('endDate', '2026-12-24T10:00:00.000Z').toISOString(),
    ).toBe('2026-12-24T10:00:00.000Z');
    for (const bad of [
      '2026-02-30',
      '2026-12-24T10:00:00',
      '24/12/2026',
      'mañana',
    ]) {
      expect(() => promotionDate('startDate', bad)).toThrow(GraphQLError);
    }
    expect(() => promotionDate('endDate', '  ')).toThrow(GraphQLError);
  });

  it('discount against the current price: null when the price is 0 or no longer higher', () => {
    expect(currentDiscount('75.00', '100.00')?.toFixed(2)).toBe('25.00');
    expect(currentDiscount('75.00', '0')).toBeNull();
    expect(currentDiscount('75.00', null)).toBeNull();
    expect(currentDiscount('75.00', '75.00')).toBeNull();
    expect(currentDiscount('75.00', '60.00')).toBeNull();
  });
});
