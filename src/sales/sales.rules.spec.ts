import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  annulmentInput,
  canAnnul,
  creditNoteLines,
  creditNoteNumber,
  caracasDay,
  counterPaymentFields,
  invoiceNumber,
  isExpired,
  lineAmounts,
  paymentBalance,
  quoteLines,
  quoteTotals,
  saleNumber,
  usdEquivalent,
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
      taxPct: '0.00',
      taxAmountUsd: '0.00',
      taxAmountVes: '0.00',
      totalUsd: '32.40',
      totalVes: '4000.00',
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

  it('adds the tax on top of the price, rounded ROUND_HALF_UP per line, in USD and VES', () => {
    // 3 × 10.80 = 32.40; 16 % = 5.184 -> 5.18; VES 5.18 × 123.456789 = 639.506... -> 639.51
    const a = lineAmounts(D('10.80'), D('3'), D('123.456789'), '16');
    expect(
      [a.taxPct, a.taxAmountUsd, a.taxAmountVes, a.totalUsd, a.totalVes].map(
        (v) => v.toFixed(2),
      ),
    ).toEqual(['16.00', '5.18', '639.51', '37.58', '4639.51']);
    // 0.03 × 16 % = 0.0048 -> 0.00: rounding never makes up a tax.
    expect(
      lineAmounts(D('0.03'), D('1'), D('1'), '16').taxAmountUsd.toFixed(2),
    ).toBe('0.00');
    expect(() => lineAmounts(D('1'), D('1'), D('1'), '-1')).toThrow(RangeError);
  });

  it('sums taxed and exempt lines: total = subtotal + taxes', () => {
    const totals = quoteTotals([
      lineAmounts(D('10'), D('2'), D('100'), '16'),
      lineAmounts(D('1.25'), D('1'), D('100')),
    ]);
    expect(
      [
        totals.subtotalUsd,
        totals.taxTotalUsd,
        totals.taxTotalVes,
        totals.totalUsd,
        totals.totalVes,
      ].map((v) => v.toFixed(2)),
    ).toEqual(['21.25', '3.20', '320.00', '24.45', '2445.00']);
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

describe('counterPaymentFields', () => {
  const base = {
    publicId: 'p',
    orderPublicId: 'o',
    paymentMethodId: 1n,
    amountOriginal: '10.50',
  };

  it('takes the amount with up to 2 decimals and trims the reference', () => {
    expect(
      counterPaymentFields({ ...base, referenceNumber: ' 123 ' }, true),
    ).toEqual({
      ...base,
      amountOriginal: D('10.50'),
      referenceNumber: '123',
    });
    expect(counterPaymentFields(base, false).referenceNumber).toBeNull();
  });

  it('requires the reference for electronic methods', async () => {
    await expectValidationError(
      sync(() => counterPaymentFields({ ...base, referenceNumber: ' ' }, true)),
      'referenceNumber',
      'REQUIRED',
    );
  });

  it('rejects zero, negative, 3 decimals and missing amounts', async () => {
    for (const amount of ['0', '-1', '1.005', 'abc'])
      await expectValidationError(
        sync(() =>
          counterPaymentFields({ ...base, amountOriginal: amount }, false),
        ),
        'amountOriginal',
        'INVALID',
      );
    await expectValidationError(
      sync(() => counterPaymentFields({ ...base, amountOriginal: '' }, false)),
      'amountOriginal',
      'REQUIRED',
    );
  });
});

describe('usdEquivalent', () => {
  it('keeps USD and converts VES with the rate, to the cent', () => {
    expect(usdEquivalent(D('12.34'), true, D('100')).toString()).toBe('12.34');
    expect(usdEquivalent(D('1256.25'), false, D('100.5')).toString()).toBe(
      '12.5',
    );
    // 1000 / 36.123456 = 27.6828... -> 27.68
    expect(usdEquivalent(D('1000'), false, D('36.123456')).toString()).toBe(
      '27.68',
    );
  });
});

describe('paymentBalance', () => {
  it('is exact only when the payments add up to the total to the cent', () => {
    expect(paymentBalance('25.00', ['10.00', '15.00'])).toMatchObject({
      exact: true,
    });
    const short = paymentBalance('25.00', ['10.00', '14.99']);
    expect(short.exact).toBe(false);
    expect(short.pending.toFixed(2)).toBe('0.01');
    const over = paymentBalance(D('25'), ['25.01']);
    expect(over.exact).toBe(false);
    expect(over.paid.gt(over.total)).toBe(true);
    expect(paymentBalance('0.30', ['0.10', '0.20']).exact).toBe(true);
    expect(paymentBalance('25.00', []).paid.toFixed(2)).toBe('0.00');
  });
});

describe('invoiceNumber and caracasDay', () => {
  it('numbers receipts FC-000001 and dates them on the Caracas day', () => {
    expect(invoiceNumber(1n)).toBe('FC-000001');
    expect(invoiceNumber(1234567n)).toBe('FC-1234567');
    expect(caracasDay(new Date('2026-12-23T03:59:00Z'))).toEqual(
      new Date('2026-12-22T00:00:00Z'),
    );
    expect(caracasDay(new Date('2026-12-23T04:00:00Z'))).toEqual(
      new Date('2026-12-23T00:00:00Z'),
    );
  });
});

describe('annulment rules (GC-10)', () => {
  it('only a confirmed sale is annulled; a cancelled one is returned', () => {
    expect(canAnnul({ status: 'CONFIRMED' })).toBe('ANNUL');
    expect(canAnnul({ status: 'CANCELLED' })).toBe('ALREADY_CANCELLED');
    expect(canAnnul({ status: 'QUOTATION' })).toBe('NOT_CONFIRMED');
  });

  it('needs a reason and a UUID for the credit note', () => {
    expect(
      annulmentInput({
        reason: ' devuelto ',
        creditNotePublicId: '0190B3A0-0000-7000-8000-0000000000D1',
      }),
    ).toEqual({
      reason: 'devuelto',
      creditNotePublicId: '0190b3a0-0000-7000-8000-0000000000d1',
    });
    expect(() =>
      annulmentInput({ reason: ' ', creditNotePublicId: 'x' }),
    ).toThrow();
    expect(() =>
      annulmentInput({ reason: 'ok', creditNotePublicId: 'x' }),
    ).toThrow();
  });

  it('credits the whole receipt or each line in proportion, never more', () => {
    const lines = [
      {
        productId: 1n,
        qty: '1',
        unitPriceUsd: '10.00',
        subtotalUsd: '10.00',
        taxAmountUsd: '0.00',
        totalUsd: '10.00',
      },
      {
        productId: 2n,
        qty: '1',
        unitPriceUsd: '20.00',
        subtotalUsd: '20.00',
        taxAmountUsd: '0.00',
        totalUsd: '20.00',
      },
    ];
    expect(creditNoteLines(lines, '30.00', '45.00').totalUsd).toBe('30.00');
    const part = creditNoteLines(lines, '30.00', '10.00');
    expect(part.totalUsd).toBe('10.00');
    expect(part.lines.map((l) => l.totalUsd)).toEqual(['3.33', '6.67']);
    expect(creditNoteNumber(7n)).toBe('NC-000007');
  });
});
