import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { priceListData, rulePrice, ruleTarget, validity } from './price-list.rules.js';

const fail = (fn: () => unknown) => Promise.resolve().then(fn);

describe('priceListData', () => {
  const valid = { code: ' taller ', name: 'Talleres', defaultAdjustmentPct: '-10' };

  it('normalizes the code and keeps the adjustment', () => {
    expect(priceListData(valid, true)).toEqual({ code: 'TALLER', name: 'Talleres', defaultAdjustmentPct: '-10' });
  });

  it.each(['code', 'name'])('requires %s on create', async (field) => {
    await expectValidationError(fail(() => priceListData({ ...valid, [field]: ' ' }, true)), field, 'REQUIRED');
  });

  it.each([
    ['code', { code: 'CON ESPACIO' }],
    ['code', { code: 'X'.repeat(31) }],
    ['defaultAdjustmentPct', { defaultAdjustmentPct: '-100' }],
    ['defaultAdjustmentPct', { defaultAdjustmentPct: '10.555' }],
    ['defaultAdjustmentPct', { defaultAdjustmentPct: '10000' }],
  ])('rejects an invalid %s', async (field, input) => {
    await expectValidationError(fail(() => priceListData({ ...valid, ...input }, true)), field, 'INVALID');
  });

  it('only includes the fields sent on update, and null clears the optional ones', () => {
    expect(priceListData({ customerCategory: null, validTo: null }, false)).toEqual({ customerCategory: null, validTo: null });
  });
});

describe('validity', () => {
  it('requires the end after the start', async () => {
    const from = new Date('2026-01-01');
    expect(() => validity(from, new Date('2026-02-01'))).not.toThrow();
    expect(() => validity(null, null)).not.toThrow();
    await expectValidationError(fail(() => validity(from, from)), 'validTo', 'INVALID');
  });
});

describe('ruleTarget', () => {
  it('needs exactly one of product or category', async () => {
    expect(ruleTarget(1n, undefined)).toEqual({ productId: 1n, productCategoryId: null });
    expect(ruleTarget(null, 2n)).toEqual({ productId: null, productCategoryId: 2n });
    await expectValidationError(fail(() => ruleTarget(null, null)), 'productId', 'REQUIRED');
    await expectValidationError(fail(() => ruleTarget(1n, 2n)), 'productCategoryId', 'INVALID');
  });
});

describe('rulePrice', () => {
  it('needs exactly one of fixed price or adjustment on create', async () => {
    expect(rulePrice({ fixedPriceUsd: '20.00' }, true)).toEqual({ fixedPriceUsd: '20.00', adjustmentPct: null });
    expect(rulePrice({ adjustmentPct: '-5' }, true)).toEqual({ fixedPriceUsd: null, adjustmentPct: '-5' });
    await expectValidationError(fail(() => rulePrice({}, true)), 'fixedPriceUsd', 'REQUIRED');
    await expectValidationError(fail(() => rulePrice({ fixedPriceUsd: '1', adjustmentPct: '1' }, true)), 'adjustmentPct', 'INVALID');
  });

  it('switches the price kind on update and leaves it alone when neither is sent', () => {
    expect(rulePrice({ adjustmentPct: '3' }, false)).toEqual({ fixedPriceUsd: null, adjustmentPct: '3' });
    expect(rulePrice({}, false)).toEqual({});
  });

  it.each([
    ['fixedPriceUsd', { fixedPriceUsd: '-1' }],
    ['adjustmentPct', { adjustmentPct: '-100' }],
  ])('rejects an invalid %s', async (field, input) => {
    await expectValidationError(fail(() => rulePrice(input, true)), field, 'INVALID');
  });
});
