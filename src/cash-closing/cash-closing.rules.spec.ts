import { describe, expect, it } from 'vitest';
import {
  difference,
  exceedsTolerance,
  expectedByCurrencyAndMethod,
  parseAuthorizationReason,
  parseCountedAmount,
} from './cash-closing.rules.js';

describe('cash-closing.rules (AF-05)', () => {
  it('groups VERIFIED payments by currency and method without ever mixing USD and VES', () => {
    const buckets = expectedByCurrencyAndMethod([
      {
        paymentMethodId: 1n,
        paymentMethodCode: 'CASH_USD',
        paymentMethodName: 'Efectivo USD',
        currencyId: 1n,
        currencyCode: 'USD',
        amountOriginal: '20.00',
      },
      {
        paymentMethodId: 1n,
        paymentMethodCode: 'CASH_USD',
        paymentMethodName: 'Efectivo USD',
        currencyId: 1n,
        currencyCode: 'USD',
        amountOriginal: '15.50',
      },
      {
        paymentMethodId: 2n,
        paymentMethodCode: 'PAGO_MOVIL',
        paymentMethodName: 'Pago Móvil',
        currencyId: 2n,
        currencyCode: 'VES',
        amountOriginal: '1250.75',
      },
    ]);
    expect(buckets).toHaveLength(2);
    expect(buckets[0]).toMatchObject({
      currencyCode: 'USD',
      paymentMethodCode: 'CASH_USD',
    });
    expect(buckets[0].expectedAmount.toFixed(2)).toBe('35.50');
    expect(buckets[1]).toMatchObject({
      currencyCode: 'VES',
      paymentMethodCode: 'PAGO_MOVIL',
    });
    expect(buckets[1].expectedAmount.toFixed(2)).toBe('1250.75');
  });

  it('computes difference = counted - expected (positive surplus, negative shortage)', () => {
    expect(difference('105.00', '100.00').toFixed(2)).toBe('5.00');
    expect(difference('97.25', '100.00').toFixed(2)).toBe('-2.75');
    expect(difference('100.00', '100.00').toFixed(2)).toBe('0.00');
  });

  it('evaluates tolerance independently for USD and VES (exact ok, 1 cent over exceeds)', () => {
    // USD tolerance = 1.00
    expect(exceedsTolerance('1.00', '1.00')).toBe(false);
    expect(exceedsTolerance('-1.00', '1.00')).toBe(false);
    expect(exceedsTolerance('1.01', '1.00')).toBe(true);
    expect(exceedsTolerance('-1.01', '1.00')).toBe(true);

    // VES tolerance = 50.00
    expect(exceedsTolerance('50.00', '50.00')).toBe(false);
    expect(exceedsTolerance('-50.01', '50.00')).toBe(true);
  });

  it('validates non-negative countedAmount and mandatory authorization reason', () => {
    expect(parseCountedAmount('0').toFixed(2)).toBe('0.00');
    expect(parseCountedAmount('123.45').toFixed(2)).toBe('123.45');
    expect(() => parseCountedAmount('-0.01')).toThrow();
    expect(() => parseAuthorizationReason('  ')).toThrow();
  });
});
