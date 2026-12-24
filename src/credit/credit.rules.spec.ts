import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import {
  computeDueDate,
  exceedsLimit,
  parseCreditLimit,
  parseMandatoryReason,
  requiresOverride,
} from './credit.rules.js';

describe('credit.rules (AF-01)', () => {
  it('accepts exact limit and rejects 1 cent over', () => {
    const exact = exceedsLimit('40.00', '60.00', '100.00');
    expect(exact.exceeded).toBe(false);
    expect(exact.excessUsd.toFixed(2)).toBe('0.00');
    expect(exact.availableUsd.toFixed(2)).toBe('60.00');
    expect(requiresOverride('40.00', '60.00', '100.00')).toBe(false);

    const overByCent = exceedsLimit('40.00', '60.01', '100.00');
    expect(overByCent.exceeded).toBe(true);
    expect(overByCent.excessUsd.toFixed(2)).toBe('0.01');
    expect(requiresOverride('40.00', '60.01', '100.00')).toBe(true);
  });

  it('treats limit 0 as no credit for any positive sale', () => {
    const res = exceedsLimit('0.00', '0.01', '0.00');
    expect(res.exceeded).toBe(true);
    expect(res.excessUsd.toFixed(2)).toBe('0.01');
    expect(res.availableUsd.toFixed(2)).toBe('0.00');
  });

  it('computes dueDate using the maximum daysDue across payment term lines (Caracas day)', () => {
    // 2026-12-23T02:00:00Z is 2026-12-22 22:00 in Caracas (UTC-4)
    const base = new Date('2026-12-23T02:00:00Z');
    const due = computeDueDate(base, [{ daysDue: 15 }, { daysDue: 30 }]);
    expect(due.toISOString().slice(0, 10)).toBe('2027-01-21');
  });

  it('rejects empty payment term lines', () => {
    expect(() => computeDueDate(new Date(), [])).toThrow();
  });

  it('parses non-negative creditLimitUsd and rejects negative or malformed values', () => {
    expect(parseCreditLimit('0').equals(new Prisma.Decimal('0'))).toBe(true);
    expect(parseCreditLimit('250.50').toFixed(2)).toBe('250.50');
    expect(() => parseCreditLimit('-10')).toThrow();
    expect(() => parseCreditLimit('10.123')).toThrow();
    expect(() => parseCreditLimit('')).toThrow();
  });

  it('requires non-empty reason', () => {
    expect(parseMandatoryReason('  Ampliación aprobada  ')).toBe(
      'Ampliación aprobada',
    );
    expect(() => parseMandatoryReason('   ')).toThrow();
  });
});
