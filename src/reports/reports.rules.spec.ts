import { describe, expect, it } from 'vitest';
import { groupByCurrency, validatePeriod } from './reports.rules.js';

describe('reports.rules (AF-06)', () => {
  it('validates period bounds (from <= to and <= 366 days)', () => {
    const ok = validatePeriod({
      from: '2026-12-01T00:00:00Z',
      to: '2026-12-31T23:59:59Z',
    });
    expect(ok.from.toISOString()).toBe('2026-12-01T00:00:00.000Z');

    expect(() =>
      validatePeriod({
        from: '2026-12-31T00:00:00Z',
        to: '2026-12-01T00:00:00Z',
      }),
    ).toThrow();

    expect(() =>
      validatePeriod({
        from: '2025-01-01T00:00:00Z',
        to: '2026-12-31T00:00:00Z',
      }),
    ).toThrow();
  });

  it('aggregates amounts strictly per currency without ever mixing USD and VES', () => {
    const totals = groupByCurrency([
      { currencyCode: 'VES', amount: '1500.25' },
      { currencyCode: 'USD', amount: '40.00' },
      { currencyCode: 'ves', amount: '500.75' },
      { currencyCode: 'usd', amount: '10.50' },
    ]);
    expect(totals).toEqual([
      { currencyCode: 'USD', amount: '50.50' },
      { currencyCode: 'VES', amount: '2001.00' },
    ]);
  });
});
