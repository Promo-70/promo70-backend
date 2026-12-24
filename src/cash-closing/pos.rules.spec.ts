import { describe, expect, it } from 'vitest';
import {
  parsePosCode,
  parsePosName,
  parseRequiredUuid,
  parseSessionStatus,
} from './pos.rules.js';

const invalid = (field: string, reason: string) => ({
  extensions: { code: 'VAL-001', details: { field, reason } },
});

describe('pos.rules', () => {
  it('parsePosCode trims, upper-cases and accepts letters, digits, - and _ up to 30', () => {
    expect(parsePosCode('  caja-01 ')).toBe('CAJA-01');
    expect(parsePosCode('POS_2')).toBe('POS_2');
    expect(parsePosCode('A'.repeat(30))).toBe('A'.repeat(30));
  });

  it('parsePosCode rejects empty, too long or other characters', () => {
    for (const raw of [undefined, null, '', '   ']) {
      expect(() => parsePosCode(raw)).toThrow(
        expect.objectContaining(invalid('code', 'REQUIRED')),
      );
    }
    for (const raw of ['A'.repeat(31), 'CAJA 01', '-CAJA', 'CAJA.01', 'CAJÁ']) {
      expect(() => parsePosCode(raw)).toThrow(
        expect.objectContaining(invalid('code', 'INVALID')),
      );
    }
  });

  it('parsePosName requires a name', () => {
    expect(parsePosName('  Caja principal ')).toBe('Caja principal');
    expect(() => parsePosName('  ')).toThrow(
      expect.objectContaining(invalid('name', 'REQUIRED')),
    );
  });

  it('parseRequiredUuid trims a UUID and reports the field otherwise', () => {
    const id = '0195a000-0000-7000-8000-000000000001';
    expect(parseRequiredUuid(` ${id} `, 'posPublicId')).toBe(id);
    for (const raw of [undefined, null, '', '  ', 12]) {
      expect(() => parseRequiredUuid(raw, 'posPublicId')).toThrow(
        expect.objectContaining(invalid('posPublicId', 'REQUIRED')),
      );
    }
    expect(() => parseRequiredUuid('not-a-uuid', 'posPublicId')).toThrow(
      expect.objectContaining(invalid('posPublicId', 'INVALID')),
    );
  });

  it('parseSessionStatus accepts the POS session statuses in any case and treats empty as no filter', () => {
    expect(parseSessionStatus(undefined)).toBeUndefined();
    expect(parseSessionStatus(null)).toBeUndefined();
    expect(parseSessionStatus('')).toBeUndefined();
    expect(parseSessionStatus(' open ')).toBe('OPEN');
    expect(parseSessionStatus('CLOSED_WITH_DIFFERENCE')).toBe(
      'CLOSED_WITH_DIFFERENCE',
    );
    expect(() => parseSessionStatus('CLOSED')).toThrow(
      expect.objectContaining(invalid('status', 'INVALID')),
    );
  });
});
