import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  canTransition,
  exceedsApprovalLimit,
  orderLines,
  orderNumber,
  orderTotal,
  rejectionReason,
  suggestedQty,
  supplierTerms,
} from './purchasing.rules.js';

const rule = (
  available: string,
  pending = '0',
  over: { isActive?: boolean } = {},
) => ({
  minQty: '10',
  maxQty: '50',
  isActive: true,
  available,
  pending,
  ...over,
});

describe('suggestedQty', () => {
  it('below the reorder point: max - available', () => {
    expect(suggestedQty(rule('4'))?.toFixed(3)).toBe('46.000');
  });

  it('at or above the reorder point: nothing to order', () => {
    expect(suggestedQty(rule('10'))).toBeNull();
    expect(suggestedQty(rule('25.5'))).toBeNull();
  });

  it('pending orders reduce the quantity; enough pending means nothing to order', () => {
    expect(suggestedQty(rule('4', '20'))?.toFixed(3)).toBe('26.000');
    expect(suggestedQty(rule('4', '46'))).toBeNull();
  });

  it('an inactive rule suggests nothing; decimals are kept to 3 places', () => {
    expect(suggestedQty(rule('1', '0', { isActive: false }))).toBeNull();
    expect(suggestedQty(rule('0.1235'))?.toFixed(3)).toBe('49.877'); // 49.8765 rounds half up
  });
});

describe('orderLines / orderTotal', () => {
  it('computes each subtotal and the exact total', () => {
    const lines = orderLines([
      { productId: 1n, orderedQty: '3', unitCostUsd: '0.10' },
      { productId: 2n, orderedQty: '1.5', unitCostUsd: '0.33' }, // 0.495 -> 0.50
    ]);
    expect(lines.map((l) => l.subtotalUsd.toFixed(2))).toEqual([
      '0.30',
      '0.50',
    ]);
    expect(orderTotal(lines).toFixed(2)).toBe('0.80');
  });

  it.each([
    [undefined, 'lines', 'REQUIRED'],
    [[], 'lines', 'REQUIRED'],
    [[{ orderedQty: '1', unitCostUsd: '1' }], 'productId', 'REQUIRED'],
    [[{ productId: 1n, unitCostUsd: '1' }], 'orderedQty', 'REQUIRED'],
    [
      [{ productId: 1n, orderedQty: '0', unitCostUsd: '1' }],
      'orderedQty',
      'INVALID',
    ],
    [
      [{ productId: 1n, orderedQty: '-2', unitCostUsd: '1' }],
      'orderedQty',
      'INVALID',
    ],
    [
      [{ productId: 1n, orderedQty: '1', unitCostUsd: '1.234' }],
      'unitCostUsd',
      'INVALID',
    ],
    [
      [
        { productId: 1n, orderedQty: '1', unitCostUsd: '1' },
        { productId: 1n, orderedQty: '2', unitCostUsd: '1' },
      ],
      'productId',
      'INVALID',
    ],
  ] as const)('invalid lines, case %#', async (lines, field, reason) => {
    await expectValidationError(
      Promise.resolve().then(() => orderLines(lines as never)),
      field,
      reason,
    );
  });
});

describe('orderNumber / supplierTerms', () => {
  it('pads the sequence', () => {
    expect(orderNumber(42n)).toBe('OC-000042');
  });

  it('validates lead time and trims conditions', async () => {
    expect(
      supplierTerms({ leadTimeDays: 15, conditions: '  30 días  ' }),
    ).toEqual({ supplierLeadTimeDays: 15, supplierConditions: '30 días' });
    expect(supplierTerms({ conditions: '' })).toEqual({
      supplierConditions: null,
    });
    await expectValidationError(
      Promise.resolve().then(() => supplierTerms({ leadTimeDays: -1 })),
      'leadTimeDays',
      'INVALID',
    );
  });
});

describe('approval rules', () => {
  it('only a pending order can be approved or rejected', () => {
    expect(canTransition('PENDING_APPROVAL', 'APPROVED')).toBe(true);
    expect(canTransition('PENDING_APPROVAL', 'REJECTED')).toBe(true);
    for (const from of [
      'APPROVED',
      'REJECTED',
      'PARTIALLY_RECEIVED',
      'RECEIVED',
      'CANCELLED',
    ]) {
      expect(canTransition(from, 'APPROVED')).toBe(false);
      expect(canTransition(from, 'REJECTED')).toBe(false);
    }
    expect(canTransition('PENDING_APPROVAL', 'RECEIVED')).toBe(false);
  });

  it('the limit applies only when set, and the limit itself is allowed', () => {
    expect(exceedsApprovalLimit('1000000.00', '0.00')).toBe(false);
    expect(exceedsApprovalLimit('500.00', '500.00')).toBe(false);
    expect(exceedsApprovalLimit('500.01', '500.00')).toBe(true);
  });

  it('the rejection reason is required and trimmed', async () => {
    expect(rejectionReason('  precio alto  ')).toBe('precio alto');
    for (const raw of [undefined, null, '', '   ']) {
      await expectValidationError(
        Promise.resolve().then(() => rejectionReason(raw)),
        'reason',
        'REQUIRED',
      );
    }
    await expectValidationError(
      Promise.resolve().then(() => rejectionReason('x'.repeat(1001))),
      'reason',
      'INVALID',
    );
  });
});
