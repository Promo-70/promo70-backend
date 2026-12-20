import { Prisma } from '../generated/prisma/client.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  adjust,
  inForce,
  type ListRecord,
  listPrice,
  pickRule,
  quantity,
  type RuleRecord,
  toQuote,
} from './pricing.rules.js';

const D = (v: string | number) => new Prisma.Decimal(v);
const list = (over: Partial<ListRecord> = {}): ListRecord => ({
  id: 1n,
  defaultAdjustmentPct: '0',
  validFrom: null,
  validTo: null,
  isActive: true,
  ...over,
});
const productRule = (minQty: string, fixed: string): RuleRecord => ({
  productId: 7n,
  productCategoryId: null,
  minQty,
  fixedPriceUsd: fixed,
  adjustmentPct: null,
});
const categoryRule = (
  categoryId: bigint,
  minQty: string,
  pct: string,
): RuleRecord => ({
  productId: null,
  productCategoryId: categoryId,
  minQty,
  fixedPriceUsd: null,
  adjustmentPct: pct,
});
const price = (
  rules: RuleRecord[],
  qty: number,
  over: Partial<ListRecord> = {},
) =>
  listPrice({
    basePrice: '100.00',
    list: list(over),
    rules,
    categoryIds: [30n, 20n, 10n],
    qty: D(qty),
    productId: 7n,
  }).toFixed(2);

describe('listPrice (the four steps of the PriceList note)', () => {
  it('step 1: without a list, the product price', () => {
    expect(
      listPrice({
        basePrice: '100',
        list: null,
        rules: [],
        categoryIds: [],
        qty: D(1),
        productId: 7n,
      }).toFixed(2),
    ).toBe('100.00');
  });

  it.each([
    [9, '95.00'],
    [10, '90.00'],
    [60, '80.00'],
  ])(
    'step 2: product rules for 1, 10 and 50 units; %i units -> %s',
    (qty, expected) => {
      const rules = [
        productRule('1', '95.00'),
        productRule('10', '90.00'),
        productRule('50', '80.00'),
      ];
      expect(price(rules, qty)).toBe(expected);
    },
  );

  it('step 3: the nearest category with an applicable rule wins (the parent when the own one has none)', () => {
    const rules = [
      categoryRule(20n, '1', '-10'),
      categoryRule(10n, '1', '-50'),
      categoryRule(30n, '100', '-30'),
    ];
    expect(price(rules, 5)).toBe('90.00'); // own category (30) needs 100 units; parent (20) applies
    expect(price(rules, 100)).toBe('70.00'); // now the own category applies
  });

  it('step 2 beats step 3: a product rule wins over any category rule', () => {
    expect(
      price([categoryRule(30n, '1', '-50'), productRule('1', '99.00')], 1),
    ).toBe('99.00');
  });

  it('step 4: no rule applies, the list default adjustment', () => {
    expect(
      price([productRule('10', '50')], 2, { defaultAdjustmentPct: '15' }),
    ).toBe('115.00');
  });

  it('a rule percentage replaces the list default', () => {
    expect(
      price([categoryRule(30n, '1', '-20')], 1, { defaultAdjustmentPct: '15' }),
    ).toBe('80.00');
  });
});

describe('pickRule / adjust / inForce / quantity', () => {
  it('pickRule ignores rules above the quantity and takes the largest min_qty', () => {
    expect(
      pickRule(
        [productRule('1', '1'), productRule('2.5', '2'), productRule('3', '3')],
        D('2.5'),
      )?.fixedPriceUsd,
    ).toBe('2');
    expect(pickRule([productRule('5', '1')], D(1))).toBeNull();
  });

  it('adjust rounds .005 up', () => {
    expect(adjust(D('10.05'), '-50').toFixed(2)).toBe('5.03'); // 5.025
  });

  it('a list out of its validity or inactive is ignored', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    expect(inForce(list(), now)).toBe(true);
    expect(
      inForce(list({ validTo: new Date('2026-12-01T00:00:00Z') }), now),
    ).toBe(false);
    expect(inForce(list({ validTo: now }), now)).toBe(false);
    expect(
      inForce(list({ validFrom: new Date('2027-01-01T00:00:00Z') }), now),
    ).toBe(false);
    expect(inForce(list({ isActive: false }), now)).toBe(false);
    expect(inForce(null, now)).toBe(false);
  });

  it('quantity defaults to 1 and rejects 0, negatives and NaN', async () => {
    expect(quantity(undefined).toString()).toBe('1');
    expect(quantity(2.5).toString()).toBe('2.5');
    for (const bad of [0, -1, Number.NaN])
      await expectValidationError(
        Promise.resolve().then(() => quantity(bad)),
        'quantity',
        'INVALID',
      );
  });
});

describe('toQuote (the only USD to VES conversion)', () => {
  const rate = {
    value: '36.500000',
    effectiveDate: new Date('2026-12-20T04:00:00Z'),
  };

  it('converts with the rate, 2 decimals, half up, and returns the rate used', () => {
    // 8.75 × 36.5 = 319.375
    expect(toQuote('8.75', rate)).toEqual({
      usd: '8.75',
      ves: '319.38',
      rateValue: '36.500000',
      rateDate: rate.effectiveDate,
      quoteRequired: false,
      quoteMessage: null,
    });
  });

  it('without a rate: USD only, no rate made up', () => {
    expect(toQuote('12', null)).toMatchObject({
      usd: '12.00',
      ves: null,
      rateValue: null,
      rateDate: null,
      quoteRequired: false,
    });
  });

  it('price 0: no amounts, quote required with its message', () => {
    const quote = toQuote('0.00', rate);
    expect(quote).toMatchObject({
      usd: null,
      ves: null,
      rateValue: null,
      rateDate: null,
      quoteRequired: true,
    });
    expect(quote.quoteMessage).toEqual(expect.any(String));
  });
});
