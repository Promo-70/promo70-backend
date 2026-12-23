import { describe, expect, it } from 'vitest';
import {
  assertValidUuid,
  canonicalJson,
  isOfflineTtlExceeded,
  parseInventoryCountPayload,
  parseQuickOrderPayload,
  MAX_CLOCK_SKEW_MS,
  parseCreatedOfflineAt,
  parseReceiptPayload,
  validateBatchMeta,
  validateResolutionInput,
} from './sync.rules.js';
import { SyncResolutionDecision } from './sync.types.js';

describe('sync.rules (PL-01)', () => {
  const validUuid = '0195a000-0000-7000-8000-000000000001';

  it('validates batch deviceId and max batch size', () => {
    expect(validateBatchMeta(' dev-1 ', [{}], 100)).toEqual({
      deviceId: 'dev-1',
    });
    expect(() => validateBatchMeta('', [{}], 100)).toThrow();
    expect(() => validateBatchMeta('dev-1', [], 100)).toThrow();
    expect(() =>
      validateBatchMeta(
        'dev-1',
        Array.from({ length: 101 }, () => ({})),
        100,
      ),
    ).toThrow();
  });

  it('validates UUID format', () => {
    expect(assertValidUuid(validUuid)).toBe(validUuid);
    expect(() => assertValidUuid('not-a-uuid')).toThrow();
  });

  it('checks offline TTL expiration', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    const within = new Date('2026-12-20T12:00:00Z'); // 48h
    const expired = new Date('2026-12-19T11:59:59Z'); // > 72h
    expect(isOfflineTtlExceeded(within, now, 72)).toBe(false);
    expect(isOfflineTtlExceeded(expired, now, 72)).toBe(true);
  });

  it('validates RECEIPT payload', () => {
    const parsed = parseReceiptPayload({
      purchaseId: validUuid,
      destLocationId: '5',
      lines: [{ productId: 10, qty: '2.5' }],
    });
    expect(parsed.purchaseId).toBe(validUuid);
    expect(parsed.destLocationId).toBe(5n);
    expect(parsed.lines[0].qty).toBe('2.500');

    expect(() =>
      parseReceiptPayload({ purchaseId: 'bad', lines: [] }),
    ).toThrow();
    expect(() =>
      parseReceiptPayload({
        purchaseId: validUuid,
        lines: [{ productId: 10, qty: '0' }],
      }),
    ).toThrow();
  });

  it('validates INVENTORY_COUNT payload', () => {
    const parsed = parseInventoryCountPayload({
      locationId: 3,
      productId: 9,
      countedQty: '12',
      baselineQty: '10',
      baselineAt: '2026-12-22T10:00:00Z',
    });
    expect(parsed.locationId).toBe(3n);
    expect(parsed.countedQty.toFixed(0)).toBe('12');

    expect(() =>
      parseInventoryCountPayload({
        locationId: 3,
        productId: 9,
        countedQty: '-1',
        baselineQty: '10',
        baselineAt: '2026-12-22T10:00:00Z',
      }),
    ).toThrow();
  });

  it('validates QUICK_ORDER payload', () => {
    const parsed = parseQuickOrderPayload({
      customerId: '7',
      lines: [{ productId: 2, qty: 3, expectedPriceUsd: '15.50' }],
    });
    expect(parsed.customerId).toBe(7n);
    expect(parsed.lines[0].expectedPriceUsd.toFixed(2)).toBe('15.50');

    expect(() => parseQuickOrderPayload({ lines: [] })).toThrow();
    expect(() =>
      parseQuickOrderPayload({
        lines: [{ productId: 2, qty: 0, expectedPriceUsd: '15.50' }],
      }),
    ).toThrow();
  });

  it('accepts createdOfflineAt up to 5 minutes ahead of the server clock and refuses later dates', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    const invalid = {
      extensions: {
        code: 'VAL-001',
        details: { field: 'createdOfflineAt', reason: 'INVALID' },
      },
    };
    expect(parseCreatedOfflineAt('2026-12-22T11:00:00Z', now)).toEqual(
      new Date('2026-12-22T11:00:00Z'),
    );
    const skewed = new Date(now.getTime() + MAX_CLOCK_SKEW_MS);
    expect(parseCreatedOfflineAt(skewed, now)).toBe(skewed);
    expect(() =>
      parseCreatedOfflineAt(
        new Date(now.getTime() + MAX_CLOCK_SKEW_MS + 1),
        now,
      ),
    ).toThrow(expect.objectContaining(invalid));
    // A post-dated operation would otherwise never exceed OFFLINE_MAX_TTL_HOURS
    expect(() => parseCreatedOfflineAt('2027-01-30T00:00:00Z', now)).toThrow(
      expect.objectContaining(invalid),
    );
    expect(() => parseCreatedOfflineAt('not a date', now)).toThrow(
      expect.objectContaining(invalid),
    );
    expect(() => parseCreatedOfflineAt(undefined, now)).toThrow(
      expect.objectContaining(invalid),
    );
  });

  it('compares payloads whatever the key order', () => {
    expect(canonicalJson({ b: 1, a: [{ y: 2, x: 1 }] })).toBe(
      canonicalJson({ a: [{ x: 1, y: 2 }], b: 1 }),
    );
    expect(canonicalJson({ a: 1 })).not.toBe(canonicalJson({ a: '1' }));
  });

  it('requires mandatory reason and valid correctedPayload on CORRECT', () => {
    expect(() =>
      validateResolutionInput(SyncResolutionDecision.DISCARD, undefined, '   '),
    ).toThrow();

    expect(() =>
      validateResolutionInput(
        SyncResolutionDecision.CORRECT,
        null,
        'Corrected qty',
      ),
    ).toThrow();

    const ok = validateResolutionInput(
      SyncResolutionDecision.CORRECT,
      { purchaseId: validUuid, lines: [{ productId: 1, qty: 2 }] },
      ' Ajuste de cantidad autorizado ',
    );
    expect(ok.reason).toBe('Ajuste de cantidad autorizado');
  });
});
