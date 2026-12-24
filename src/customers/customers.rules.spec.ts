import { describe, expect, it } from 'vitest';
import {
  canViewProfile,
  normalizeAlias,
  normalizePlate,
  normalizeVin,
} from './customers.rules.js';

describe('customers.rules (SC-04)', () => {
  it('checks profile ownership and staff permission (canViewProfile)', () => {
    // Staff with customers.profile.read can open any customer
    expect(canViewProfile({ partnerId: null, canReadAny: true }, 10n)).toBe(
      true,
    );
    expect(canViewProfile({ partnerId: 1n, canReadAny: true }, 99n)).toBe(true);

    // Customer can open only their own profile
    expect(canViewProfile({ partnerId: 10n, canReadAny: false }, 10n)).toBe(
      true,
    );
    expect(canViewProfile({ partnerId: 10n, canReadAny: false }, 20n)).toBe(
      false,
    );
    expect(canViewProfile({ partnerId: 10n, canReadAny: false }, null)).toBe(
      false,
    );
    expect(canViewProfile({ partnerId: null, canReadAny: false }, 10n)).toBe(
      false,
    );
  });

  it('normalizes licensePlate and VIN (uppercase, no spaces) and validates max length', () => {
    expect(normalizePlate('  ab 123 cd ')).toBe('AB123CD');
    expect(normalizePlate('   ')).toBeNull();
    expect(normalizePlate(null)).toBeNull();
    expect(() => normalizePlate('A'.repeat(21))).toThrow();

    expect(normalizeVin(' 1hg cm826 33a004352 ')).toBe('1HGCM82633A004352');
    expect(normalizeVin('')).toBeNull();
    expect(() => normalizeVin('V'.repeat(51))).toThrow();

    expect(normalizeAlias('  Corolla Blanco  ')).toBe('Corolla Blanco');
    expect(normalizeAlias('   ')).toBeNull();
  });
});
