import { describe, expect, it } from 'vitest';
import type { WarrantyStatus } from '../generated/prisma/client.js';
import {
  availableToClaim,
  canTransition,
  coverageDeadline,
  isWithinCoverage,
  parseClaimedQty,
  parseClaimReason,
  parseEvidenceUrls,
  parseResolutionNotes,
  parseResolutionType,
  parseVerifiedCause,
} from './after-sales.rules.js';

describe('after-sales.rules (SC-01 & SC-02)', () => {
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

  it('enforces the full WarrantyStatus state machine (SC-02 RT-03)', () => {
    const statuses: WarrantyStatus[] = [
      'UNDER_REVIEW',
      'IN_CUSTODY',
      'APPROVED',
      'REJECTED',
      'RESOLVED',
    ];
    const allowed = new Set([
      'UNDER_REVIEW->IN_CUSTODY',
      'UNDER_REVIEW->REJECTED',
      'IN_CUSTODY->APPROVED',
      'IN_CUSTODY->REJECTED',
      'APPROVED->RESOLVED',
    ]);
    for (const from of statuses) {
      for (const to of statuses) {
        expect(canTransition(from, to)).toBe(allowed.has(`${from}->${to}`));
      }
    }
  });

  it('validates SC-02 evaluation and resolution fields', () => {
    expect(parseVerifiedCause('  Defecto de fábrica  ')).toBe(
      'Defecto de fábrica',
    );
    expect(() => parseVerifiedCause('')).toThrow();
    expect(parseResolutionType('credit_note')).toBe('CREDIT_NOTE');
    expect(parseResolutionType('REPLACEMENT')).toBe('REPLACEMENT');
    expect(parseResolutionType('REJECTED')).toBe('REJECTED');
    expect(() => parseResolutionType('REFUND')).toThrow();
    expect(parseResolutionNotes('  Aprobado por falla OEM  ')).toBe(
      'Aprobado por falla OEM',
    );
    expect(() => parseResolutionNotes('   ')).toThrow();
  });
});
