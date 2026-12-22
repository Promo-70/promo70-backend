import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  canPublish,
  hasPdfTrailer,
  hitRank,
  isPdfHeader,
  passRate,
  passes,
  sourceData,
} from './technical-source.rules.js';

const runs = (hits: number, total = 20) =>
  Array.from({ length: total }, (_, i) => ({ hitRank: i < hits ? 1 : null }));

describe('sourceData', () => {
  it('trims and accepts the three source types', () => {
    expect(
      sourceData({
        title: '  Catálogo Denso ',
        sourceType: 'OEM_MANUAL',
        version: ' 2026 ',
      }),
    ).toEqual({
      title: 'Catálogo Denso',
      sourceType: 'OEM_MANUAL',
      version: '2026',
    });
  });

  it.each([
    [
      { title: '', sourceType: 'OEM_MANUAL', version: '1' },
      'title',
      'REQUIRED',
    ],
    [
      { title: 'x'.repeat(251), sourceType: 'OEM_MANUAL', version: '1' },
      'title',
      'INVALID',
    ],
    [
      { title: 'T', sourceType: 'OEM_MANUAL', version: '' },
      'version',
      'REQUIRED',
    ],
    [
      { title: 'T', sourceType: 'OEM_MANUAL', version: 'v'.repeat(51) },
      'version',
      'INVALID',
    ],
    [{ title: 'T', sourceType: null, version: '1' }, 'sourceType', 'REQUIRED'],
    [{ title: 'T', sourceType: 'BLOG', version: '1' }, 'sourceType', 'INVALID'],
  ])('rejects %o on %s', async (input, field, reason) => {
    await expectValidationError(
      Promise.resolve().then(() => sourceData(input)),
      field,
      reason,
    );
  });
});

describe('hitRank and passes', () => {
  const results = [
    { reference: 'p. 10', productId: null },
    { reference: 'DEN-123', productId: 5n },
    { reference: 'p. 12', productId: null },
    { reference: 'BOS-9', productId: 9n },
  ];

  it('finds the reference without case or spaces', () => {
    expect(
      hitRank(
        { expectedReference: ' den-123 ', expectedProductId: null },
        results,
      ),
    ).toBe(2);
  });

  it('finds the expected product', () => {
    expect(
      hitRank({ expectedReference: null, expectedProductId: 9n }, results),
    ).toBe(4);
  });

  it('is null when nothing matches or nothing is expected', () => {
    expect(
      hitRank({ expectedReference: 'X', expectedProductId: null }, results),
    ).toBeNull();
    expect(
      hitRank({ expectedReference: null, expectedProductId: null }, results),
    ).toBeNull();
  });

  it('passes at rank 3 and not at 4', () => {
    expect(passes(3)).toBe(true);
    expect(passes(4)).toBe(false);
    expect(passes(null)).toBe(false);
  });
});

describe('canPublish', () => {
  it('needs at least 18 of 20', () => {
    expect(passRate(runs(18))).toBe(18);
    expect(canPublish(runs(18))).toBe(true);
    expect(canPublish(runs(17))).toBe(false);
  });

  it('needs exactly 20 queries', () => {
    expect(canPublish(runs(19, 19))).toBe(false);
    expect(canPublish(runs(21, 21))).toBe(false);
  });
});

describe('PDF checks', () => {
  it('reads the header and trailer', () => {
    expect(isPdfHeader(Buffer.from('%PDF-1.7\n'))).toBe(true);
    expect(isPdfHeader(Buffer.from('PK\u0003\u0004'))).toBe(false);
    expect(hasPdfTrailer(Buffer.from('...\n%%EOF\n'))).toBe(true);
    expect(hasPdfTrailer(Buffer.from('...endobj'))).toBe(false);
  });
});
