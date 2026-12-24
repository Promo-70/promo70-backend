import { describe, expect, it } from 'vitest';
import {
  applyToBalance,
  canVerify,
  isAllowedReceiptUrl,
  isOverdue,
  isReportable,
  parseOptionalReceiptUrl,
  parsePaymentAmount,
  parsePaymentDate,
  parsePaymentDescription,
  parsePaymentReference,
  parseRejectionReason,
  receiptImageHosts,
  requiresReference,
  usdEquivalent,
} from './payments.rules.js';

describe('payments.rules (AF-02)', () => {
  it('checks requiresReference from payment method', () => {
    expect(requiresReference({ requiresReference: true })).toBe(true);
    expect(requiresReference({ requiresReference: false })).toBe(false);
  });

  it('allows reporting only on CONFIRMED credit sales with open balance > 0', () => {
    expect(
      isReportable({
        isCreditSale: true,
        status: 'CONFIRMED',
        balanceDueUsd: '10.00',
      }),
    ).toBe(true);
    expect(
      isReportable({
        isCreditSale: false,
        status: 'CONFIRMED',
        balanceDueUsd: '10.00',
      }),
    ).toBe(false);
    expect(
      isReportable({
        isCreditSale: true,
        status: 'QUOTATION',
        balanceDueUsd: '10.00',
      }),
    ).toBe(false);
    expect(
      isReportable({
        isCreditSale: true,
        status: 'CONFIRMED',
        balanceDueUsd: '0.00',
      }),
    ).toBe(false);
  });

  it('computes usdEquivalent with Prisma.Decimal including 6-decimal VES rates', () => {
    expect(usdEquivalent('50.00', true, '52.123456').toFixed(2)).toBe('50.00');
    // 2606.17 / 52.123456 = 49.999946... -> 50.00
    expect(usdEquivalent('2606.17', false, '52.123456').toFixed(2)).toBe(
      '50.00',
    );
    // 100.00 / 36.451234 = 2.743391... -> 2.74
    expect(usdEquivalent('100.00', false, '36.451234').toFixed(2)).toBe('2.74');
  });

  it('detects overdue credit orders using Caracas calendar date', () => {
    const due = new Date('2026-12-20T00:00:00Z');
    const after = new Date('2026-12-21T15:00:00Z');
    const sameDay = new Date('2026-12-20T15:00:00Z');
    expect(isOverdue(due, '10.00', after)).toBe(true);
    expect(isOverdue(due, '10.00', sameDay)).toBe(false);
    expect(isOverdue(due, '0.00', after)).toBe(false);
  });

  it('validates amount, description, reference, date, and optional receipt URL', () => {
    expect(parsePaymentAmount('25.50').toFixed(2)).toBe('25.50');
    expect(() => parsePaymentAmount('0')).toThrow();
    expect(() => parsePaymentAmount('-5')).toThrow();
    expect(() => parsePaymentDescription('   ')).toThrow();
    expect(() => parsePaymentReference('', true)).toThrow();
    expect(parsePaymentReference('', false)).toBeNull();
    expect(parsePaymentReference('  REF-123 ', true)).toBe('REF-123');
    expect(parseOptionalReceiptUrl('https://files.example.test/r.jpg')).toBe(
      'https://files.example.test/r.jpg',
    );
    expect(() => parseOptionalReceiptUrl('ftp://bad')).toThrow();

    const now = new Date('2026-12-23T12:00:00Z');
    expect(() =>
      parsePaymentDate(new Date('2026-12-23T13:00:00Z'), now),
    ).toThrow();
  });

  it('checks verification eligibility (REPORTED only and separation of duties)', () => {
    expect(canVerify({ status: 'REPORTED', reportedBy: 1n }, 2n)).toEqual({
      ok: true,
    });
    expect(canVerify({ status: 'REPORTED', reportedBy: 1n }, 1n)).toEqual({
      ok: false,
      reason: 'SAME_USER',
    });
    expect(canVerify({ status: 'VERIFIED', reportedBy: 1n }, 2n)).toEqual({
      ok: false,
      reason: 'ALREADY_PROCESSED',
    });
    expect(canVerify({ status: 'REJECTED', reportedBy: 1n }, 2n)).toEqual({
      ok: false,
      reason: 'ALREADY_PROCESSED',
    });
  });

  it('applies exact, partial, and over-balance payments without going negative', () => {
    const exact = applyToBalance('50.00', '50.00');
    expect(exact.appliedUsd.toFixed(2)).toBe('50.00');
    expect(exact.newSaleBalanceUsd.toFixed(2)).toBe('0.00');
    expect(exact.excessUsd.toFixed(2)).toBe('0.00');

    const partial = applyToBalance('50.00', '20.00');
    expect(partial.appliedUsd.toFixed(2)).toBe('20.00');
    expect(partial.newSaleBalanceUsd.toFixed(2)).toBe('30.00');

    const over = applyToBalance('50.00', '70.00');
    expect(over.appliedUsd.toFixed(2)).toBe('50.00');
    expect(over.newSaleBalanceUsd.toFixed(2)).toBe('0.00');
    expect(over.excessUsd.toFixed(2)).toBe('20.00');

    expect(() => parseRejectionReason('  ')).toThrow();
    expect(parseRejectionReason('  No aparece en banco ')).toBe(
      'No aparece en banco',
    );
  });
});

describe('receipt image hosts (AF-04, SSRF)', () => {
  const hosts = receiptImageHosts([
    'cdn.example.test, files.example.test:8443',
    'https://storage.example.test/bucket',
    undefined,
    'http://localhost:9000',
  ]);

  it('takes host and port from plain hosts and endpoint URLs', () => {
    expect([...hosts].sort()).toEqual([
      'cdn.example.test',
      'files.example.test:8443',
      'localhost:9000',
      'storage.example.test',
    ]);
  });

  it('accepts only http(s) URLs of those hosts without credentials', () => {
    expect(isAllowedReceiptUrl('https://cdn.example.test/r/1.jpg', hosts)).toBe(
      true,
    );
    expect(isAllowedReceiptUrl('http://localhost:9000/b/r.png', hosts)).toBe(
      true,
    );
    for (const url of [
      'https://cdn.example.test:444/r.jpg',
      'http://169.254.169.254/latest',
      'file:///etc/passwd',
      'ftp://cdn.example.test/r.jpg',
      'https://u:p@cdn.example.test/r.jpg',
      'https://cdn.example.test.evil.io/r.jpg',
      'not a url',
    ])
      expect(isAllowedReceiptUrl(url, hosts)).toBe(false);
    expect(
      isAllowedReceiptUrl('https://cdn.example.test/r.jpg', new Set()),
    ).toBe(false);
  });
});
