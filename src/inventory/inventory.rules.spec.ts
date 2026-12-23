import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  adjustmentReason,
  canReview,
  countDifference,
  countLines,
  countStatusAfterSubmit,
  reviewText,
  locationAllows,
  pickingNumber,
  purchaseStatusAfter,
  receiptDifferences,
  receiptLines,
  totalsByProduct,
} from './inventory.rules.js';

const loc = (
  locationType: 'INTERNAL' | 'DAMAGED' | 'CUSTODY' | 'SUPPLIER',
  isSellable: boolean,
  isActive = true,
) => ({ locationType, isSellable, isActive });

describe('receiptLines', () => {
  it('defaults condition and location; keeps 3 decimals', () => {
    const [line] = receiptLines(
      [{ productId: 1n, doneQty: '2.5' }],
      7n,
      'AVAILABLE',
    );
    expect(line).toMatchObject({
      productId: 1n,
      condition: 'AVAILABLE',
      locationId: 7n,
      lotId: null,
      scannedByCamera: false,
    });
    expect(line.doneQty.toString()).toBe('2.5');
  });

  it('the same product may come good and damaged, to different places', () => {
    const lines = receiptLines(
      [
        { productId: 1n, doneQty: '8' },
        { productId: 1n, doneQty: '2', condition: 'DAMAGED', locationId: 2n },
      ],
      1n,
      'AVAILABLE',
    );
    expect(totalsByProduct(lines).get(1n)?.toString()).toBe('10');
  });

  it.each([
    [undefined, 1n, 'lines', 'REQUIRED'],
    [[{ doneQty: '1' }], 1n, 'productId', 'REQUIRED'],
    [[{ productId: 1n }], 1n, 'doneQty', 'REQUIRED'],
    [[{ productId: 1n, doneQty: '0' }], 1n, 'doneQty', 'INVALID'],
    [[{ productId: 1n, doneQty: '1.2345' }], 1n, 'doneQty', 'INVALID'],
    [[{ productId: 1n, doneQty: '1' }], null, 'destLocationId', 'REQUIRED'],
    [
      [
        { productId: 1n, doneQty: '1' },
        { productId: 1n, doneQty: '2' },
      ],
      1n,
      'productId',
      'INVALID',
    ],
  ] as const)('invalid lines, case %#', async (lines, dest, field, reason) => {
    await expectValidationError(
      Promise.resolve().then(() =>
        receiptLines(lines as never, dest, 'AVAILABLE'),
      ),
      field,
      reason,
    );
  });
});

describe('locationAllows', () => {
  it('good units only to a sellable internal location', () => {
    expect(locationAllows('AVAILABLE', loc('INTERNAL', true))).toBe(true);
    expect(locationAllows('AVAILABLE', loc('INTERNAL', false))).toBe(false);
    expect(locationAllows('AVAILABLE', loc('DAMAGED', false))).toBe(false);
  });

  it('damaged to DAMAGED, custody to CUSTODY; never to an inactive location', () => {
    expect(locationAllows('DAMAGED', loc('DAMAGED', false))).toBe(true);
    expect(locationAllows('DAMAGED', loc('INTERNAL', true))).toBe(false);
    expect(locationAllows('IN_CUSTODY', loc('CUSTODY', false))).toBe(true);
    expect(locationAllows('IN_CUSTODY', loc('DAMAGED', false))).toBe(false);
    expect(locationAllows('AVAILABLE', loc('INTERNAL', true, false))).toBe(
      false,
    );
  });
});

describe('receiptDifferences / purchaseStatusAfter', () => {
  const ordered = [
    { purchaseLineId: 1n, productId: 10n, orderedQty: '10', receivedQty: '4' },
    { purchaseLineId: 2n, productId: 20n, orderedQty: '5', receivedQty: '0' },
  ];

  it('shortage per line after this receipt; partial while any line is missing', () => {
    const diff = receiptDifferences(
      ordered,
      new Map([[10n, new Prisma.Decimal('6')]]),
    );
    expect(diff).toEqual([
      {
        purchaseLineId: 1n,
        productId: 10n,
        orderedQty: '10',
        previouslyReceivedQty: '4',
        receivedNowQty: '6',
        shortageQty: '0',
        excessQty: '0',
      },
      {
        purchaseLineId: 2n,
        productId: 20n,
        orderedQty: '5',
        previouslyReceivedQty: '0',
        receivedNowQty: '0',
        shortageQty: '5',
        excessQty: '0',
      },
    ]);
    expect(purchaseStatusAfter(diff)).toBe('PARTIALLY_RECEIVED');
  });

  it('RECEIVED when every line is complete; excess is reported', () => {
    const diff = receiptDifferences(
      ordered,
      new Map([
        [10n, new Prisma.Decimal('7')],
        [20n, new Prisma.Decimal('5')],
      ]),
    );
    expect(diff[0].excessQty).toBe('1');
    expect(purchaseStatusAfter(diff)).toBe('RECEIVED');
  });

  it('numbers documents by type', () => {
    expect(pickingNumber('REC', 7n)).toBe('REC-000007');
    expect(pickingNumber('DEV', 1234567n)).toBe('DEV-1234567');
  });
});

describe('count rules (SE-08)', () => {
  const D = (v: string) => new Prisma.Decimal(v);

  it('a difference is counted minus registered', () => {
    expect(countDifference(D('8'), D('10')).toString()).toBe('-2');
    expect(countDifference(D('3.5'), D('0')).toString()).toBe('3.5');
  });

  it('approved at once only when nothing differs', () => {
    expect(countStatusAfterSubmit([D('0'), D('0')])).toBe('APPROVED');
    expect(countStatusAfterSubmit([D('0'), D('-1')])).toBe('PENDING_APPROVAL');
  });

  it('never reviewed by the counter, only while pending', () => {
    expect(canReview({ status: 'PENDING_APPROVAL', countedBy: 1n }, 2n)).toBe(
      'OK',
    );
    expect(canReview({ status: 'PENDING_APPROVAL', countedBy: 1n }, 1n)).toBe(
      'SELF_REVIEW',
    );
    expect(canReview({ status: 'APPROVED', countedBy: 1n }, 2n)).toBe(
      'NOT_PENDING',
    );
  });

  it('adjustment reason defaults to a count difference', () => {
    expect(adjustmentReason(null)).toBe('COUNT_DIFF');
    expect(adjustmentReason(' shrinkage_damage ')).toBe('SHRINKAGE_DAMAGE');
    expect(() => adjustmentReason('THEFT')).toThrow();
  });

  it('count lines: zero allowed, 3 decimals, each product and lot once', () => {
    expect(
      countLines([
        { productId: 1n, countedQty: '0' },
        { productId: 1n, lotId: 7n, countedQty: '2.125' },
      ]).map((l) => [l.lotId, l.countedQty.toString()]),
    ).toEqual([
      [null, '0'],
      [7n, '2.125'],
    ]);
    expect(() => countLines([])).toThrow();
    expect(() =>
      countLines(
        Array.from({ length: 201 }, (_, i) => ({
          productId: BigInt(i),
          countedQty: '1',
        })),
      ),
    ).toThrow();
  });

  it('review text is required and at most 500 characters', () => {
    expect(reviewText('  ok ', 'cause')).toBe('ok');
    expect(() => reviewText('', 'cause')).toThrow();
    expect(() => reviewText('x'.repeat(501), 'cause')).toThrow();
  });
});
