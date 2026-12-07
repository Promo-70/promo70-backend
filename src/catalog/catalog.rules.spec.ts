import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  alternateCodeData,
  categoryData,
  compatibilityTarget,
  determinantValue,
  equivalencePair,
  isCycle,
  manufacturerBrandData,
  productData,
  slugify,
} from './catalog.rules.js';

const fail = (fn: () => unknown) => Promise.resolve().then(fn);

describe('slugify', () => {
  it('lowercases, drops accents and joins words with hyphens', () => {
    expect(slugify('  Suspensión y Dirección ')).toBe('suspension-y-direccion');
    expect(slugify('Filtro de aceite (motor)')).toBe('filtro-de-aceite-motor');
  });
});

describe('categoryData', () => {
  it('builds the slug from the parent slug and the name', () => {
    expect(categoryData({ name: 'Filtro de aceite' }, { parentSlug: 'motor/filtros', create: true })).toEqual({
      name: 'Filtro de aceite',
      slug: 'motor/filtros/filtro-de-aceite',
    });
  });

  it('keeps a valid slug that was sent', () => {
    expect(categoryData({ name: 'Frenos', slug: 'Frenos/Discos' }, { create: true }).slug).toBe('frenos/discos');
  });

  it.each(['con espacio', 'doble//barra', '-guion', 'ñandú'])('rejects the slug %j', async (slug) => {
    await expectValidationError(fail(() => categoryData({ name: 'X', slug }, { create: true })), 'slug', 'INVALID');
  });

  it('requires the name on create, not on update', async () => {
    await expectValidationError(fail(() => categoryData({}, { create: true })), 'name', 'REQUIRED');
    expect(categoryData({ sortOrder: 3 }, { create: false })).toEqual({ sortOrder: 3 });
  });

  it.each([
    ['sortOrder', { sortOrder: -1 }],
    ['warrantyCoverageDays', { warrantyCoverageDays: -5 }],
  ])('rejects a negative %s', async (field, input) => {
    await expectValidationError(fail(() => categoryData(input, { create: false })), field, 'INVALID');
  });

  it('does not accept null for a column that cannot be empty', async () => {
    await expectValidationError(fail(() => categoryData({ isActive: null }, { create: false })), 'isActive', 'REQUIRED');
  });

  it('clears the determinant variable with null', () => {
    expect(categoryData({ determinantVariableName: null }, { create: false })).toEqual({ determinantVariableName: null });
  });
});

describe('isCycle', () => {
  it('detects a parent that is the category itself or one of its descendants', () => {
    expect(isCycle(5n, [5n])).toBe(true);
    expect(isCycle(5n, [9n, 7n, 5n, 1n])).toBe(true);
    expect(isCycle(5n, [9n, 1n])).toBe(false);
  });
});

describe('manufacturerBrandData', () => {
  it('requires and trims the name on create, and omits missing fields on update', async () => {
    expect(manufacturerBrandData({ name: '  Denso  ' }, true)).toEqual({ name: 'Denso' });
    expect(manufacturerBrandData({ isActive: false }, false)).toEqual({ isActive: false });
    await expectValidationError(fail(() => manufacturerBrandData({}, true)), 'name', 'REQUIRED');
    await expectValidationError(fail(() => manufacturerBrandData({ isActive: null }, false)), 'isActive', 'REQUIRED');
  });
});

describe('productData', () => {
  const valid = {
    categoryId: 1n,
    unitMeasureId: 2n,
    oemCode: ' 04465-02220 ',
    internalSku: 'frn-001',
    name: 'Pastillas de freno',
    manufacturerBrandId: 3n,
    priceUsd: '25.50',
  };

  it('normalizes the codes and keeps the rest', () => {
    expect(productData(valid, true)).toMatchObject({
      oemCode: '04465-02220',
      internalSku: 'FRN-001',
      manufacturerBrandId: 3n,
      priceUsd: '25.50',
    });
  });

  it.each(['categoryId', 'unitMeasureId', 'oemCode', 'internalSku', 'name', 'manufacturerBrandId', 'priceUsd'])(
    'requires %s on create',
    async (field) => {
      await expectValidationError(fail(() => productData({ ...valid, [field]: null }, true)), field, 'REQUIRED');
    },
  );

  it.each([
    ['priceUsd', { priceUsd: '-1' }],
    ['priceUsd', { priceUsd: '1.999' }],
    ['costUsd', { costUsd: '-0.01' }],
    ['technicalSpecs', { technicalSpecs: ['a'] }],
    ['technicalSpecs', { technicalSpecs: 'texto' }],
  ])('rejects an invalid %s', async (field, input) => {
    await expectValidationError(fail(() => productData({ ...valid, ...input }, true)), field, 'INVALID');
  });

  it('only includes the fields sent on update', () => {
    expect(productData({ name: ' Nuevo ', taxId: null }, false)).toEqual({ name: 'Nuevo', taxId: null });
  });
});

describe('alternateCodeData', () => {
  it('uppercases the code and rejects the product own OEM code', async () => {
    expect(alternateCodeData({ alternateCode: ' gdb 3425 ', brandReference: 'TRW' }, '04465-02220', true)).toEqual({
      alternateCode: 'GDB 3425',
      brandReference: 'TRW',
    });
    await expectValidationError(
      fail(() => alternateCodeData({ alternateCode: '04465 02220' }, '04465-02220', true)),
      'alternateCode',
      'INVALID',
    );
  });
});

describe('equivalencePair', () => {
  it('rejects a product equivalent to itself', async () => {
    expect(equivalencePair(1n, 2n)).toEqual({ productId: 1n, equivalentProductId: 2n });
    await expectValidationError(fail(() => equivalencePair(1n, 1n)), 'equivalentProductId', 'INVALID');
    await expectValidationError(fail(() => equivalencePair(1n, null)), 'equivalentProductId', 'REQUIRED');
  });
});

describe('compatibilityTarget', () => {
  it('needs exactly one of car or engine', async () => {
    expect(compatibilityTarget(3n, null)).toEqual({ carId: 3n, engineId: null });
    expect(compatibilityTarget(undefined, 4n)).toEqual({ carId: null, engineId: 4n });
    await expectValidationError(fail(() => compatibilityTarget(null, null)), 'carId', 'REQUIRED');
    await expectValidationError(fail(() => compatibilityTarget(3n, 4n)), 'engineId', 'INVALID');
  });
});

describe('determinantValue', () => {
  it('is required when the category defines a variable and empty otherwise', async () => {
    expect(determinantValue(' 90A ', 'Amperaje')).toBe('90A');
    expect(determinantValue(null, null)).toBeNull();
    await expectValidationError(fail(() => determinantValue(' ', 'Amperaje')), 'determinantVariableValue', 'REQUIRED');
    await expectValidationError(fail(() => determinantValue('90A', null)), 'determinantVariableValue', 'INVALID');
  });
});
