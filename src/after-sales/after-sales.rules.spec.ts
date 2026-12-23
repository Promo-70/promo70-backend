import { describe, expect, it } from 'vitest';
import {
  availableToClaim,
  coverageDeadline,
  isWithinCoverage,
  parseClaimedQty,
  parseClaimReason,
  parseEvidenceUrls,
} from './after-sales.rules.js';

describe('after-sales.rules (SC-01)', () => {
  it('computes coverageDeadline and checks boundary day inclusively', () => {
    const delivered = new Date('2026-12-01T15:00:00Z');
    const deadline = coverageDeadline(delivered, 30);
    expect(deadline.toISOString().slice(0, 10)).toBe('2026-12-31');

    // Exact deadline day (Caracas) -> within coverage
    expect(isWithinCoverage(new Date('2026-12-31T20:00:00Z'), deadline)).toBe(
      true,
    );
    // Next day (Caracas) -> out of coverage
    expect(isWithinCoverage(new Date('2027-01-01T12:00:00Z'), deadline)).toBe(
      false,
    );
  });

  it('computes availableToClaim discounting already claimed active quantities', () => {
    expect(availableToClaim('5.000', '0').toFixed(3)).toBe('5.000');
    expect(availableToClaim('5.000', '2.500').toFixed(3)).toBe('2.500');
    expect(availableToClaim('5.000', '5.000').toFixed(3)).toBe('0.000');
    expect(availableToClaim('5.000', '6.000').toFixed(3)).toBe('0.000');
  });

  it('validates claimedQty, mandatory reason, and evidenceUrls', () => {
    expect(parseClaimedQty('2.5').toFixed(3)).toBe('2.500');
    expect(() => parseClaimedQty('0')).toThrow();
    expect(() => parseClaimedQty('-1')).toThrow();
    expect(() => parseClaimReason('   ')).toThrow();
    expect(
      parseEvidenceUrls(['https://cdn.example.test/photo1.jpg']),
    ).toEqual(['https://cdn.example.test/photo1.jpg']);
    expect(() => parseEvidenceUrls(['ftp://invalid'])).toThrow();
  });
});
