import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import {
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
