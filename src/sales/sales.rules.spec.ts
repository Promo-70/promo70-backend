import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  isExpired,
  lineAmounts,
  quoteLines,
  quoteTotals,
  saleNumber,
  validUntil,
} from './sales.rules.js';

const D = (v: string) => new Prisma.Decimal(v);
const sync = (fn: () => unknown) => Promise.resolve().then(fn);

describe('quoteLines', () => {
  it('accepts quantities with up to 3 decimals', () => {
    expect(
      quoteLines([
        { productId: 1n, qty: '1.5' },
        { productId: 2n, qty: 2 },
      ]).map((l) => l.qty.toString()),
    ).toEqual(['1.5', '2']);
  });

  it.each([
    [[], 'lines', 'REQUIRED'],
    [[{ qty: '1' }], 'lines.0.productId', 'REQUIRED'],
    [[{ productId: 1n }], 'lines.0.qty', 'REQUIRED'],
    [[{ productId: 1n, qty: '0' }], 'lines.0.qty', 'INVALID'],
    [[{ productId: 1n, qty: '1.2345' }], 'lines.0.qty', 'INVALID'],
    [[{ productId: 1n, qty: '-1' }], 'lines.0.qty', 'INVALID'],
    [
      [
        { productId: 1n, qty: '1' },
        { productId: 1n, qty: '2' },
      ],
      'lines.1.productId',
      'INVALID',
    ],
  ])('refuses case %# on field %s', async (lines, field, reason) => {
    await expectValidationError(
      sync(() => quoteLines(lines)),
      field,
      reason as 'REQUIRED' | 'INVALID',
    );
  });

  it('refuses more than 100 lines', async () => {
    const lines = Array.from({ length: 101 }, (_, i) => ({
      productId: BigInt(i + 1),
      qty: '1',
    }));
    await expectValidationError(
      sync(() => quoteLines(lines)),
      'lines',
      'INVALID',
    );
  });
});

describe('amounts and totals', () => {
  it('freezes both currencies with ROUND_HALF_UP', () => {
    const a = lineAmounts(D('10.80'), D('3'), D('123.456789'));
    expect(
      Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v.toFixed(2)])),
    ).toEqual({
      unitPriceUsd: '10.80',
      unitPriceVes: '1333.33',
      subtotalUsd: '32.40',
      subtotalVes: '4000.00',
    });
    const b = lineAmounts(D('0.335'), D('1.5'), D('2'));
    expect(b.unitPriceUsd.toFixed(2)).toBe('0.34');
    expect(b.subtotalUsd.toFixed(2)).toBe('0.51');
  });

  it('sums the lines', () => {
    const totals = quoteTotals([
      lineAmounts(D('10'), D('2'), D('100')),
      lineAmounts(D('1.25'), D('1'), D('100')),
    ]);
    expect([
      totals.subtotalUsd.toFixed(2),
      totals.totalUsd.toFixed(2),
      totals.totalVes.toFixed(2),
    ]).toEqual(['21.25', '21.25', '2125.00']);
  });
});

describe('validity and numbers', () => {
  it('is valid strictly before valid_until', () => {
    const now = new Date('2026-12-22T10:00:00Z');
    const end = validUntil(now, 7);
    expect(end.toISOString()).toBe('2026-12-29T10:00:00.000Z');
    expect(isExpired(end, new Date(end.getTime() - 1))).toBe(false);
    expect(isExpired(end, end)).toBe(true);
    expect(isExpired(null, now)).toBe(false);
  });

  it('formats the sale number', () => {
    expect(saleNumber(42n)).toBe('V-000042');
  });
});
