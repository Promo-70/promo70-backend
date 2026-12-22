import { Prisma } from '../../generated/prisma/client.js';
import type { CsvRecord } from '../imports.rules.js';
import {
  ProductsStrategy,
  type ProductItem,
  type ProductsContext,
} from './products.strategy.js';

const strategy = new ProductsStrategy();
const all = () => true;
const none = () => false;

function ctx(
  existing: ProductsContext['existing'] = new Map(),
): ProductsContext {
  return {
    categories: new Map([['MOTOR/FILTROS', 10n]]),
    units: new Map([['UND', 20n]]),
    manufacturers: new Map([['DENSO', 30n]]),
    taxes: new Map([['IVA', 40n]]),
    existing,
  };
}

const row = (values: Record<string, string>, line = 2): CsvRecord => ({
  row: line,
  values: {
    internal_sku: 'fil-1',
    oem_code: 'abc-1',
    name: 'Filtro',
    category_slug: 'motor/filtros',
    unit_code: 'und',
    manufacturer: 'denso',
    price_usd: '8.50',
    ...values,
  },
});

const existing = (
  values: Partial<ReturnType<ProductsContext['existing']['get']> & object> = {},
) =>
  new Map([
    [
      'FIL-1',
      {
        id: 99n,
        priceUsd: new Prisma.Decimal('8.50'),
        costUsd: new Prisma.Decimal('4.00'),
        fitmentType: 'SPECIFIC' as const,
        hasCompatibilities: false,
        ...values,
      },
    ],
  ]);

describe('ProductsStrategy.validateRow', () => {
  it('creates a valid new product with resolved references and catalog normalization', () => {
    const result = strategy.validateRow(
      row({ tax_code: 'iva', cost_usd: '4.20' }),
      ctx(),
      none,
    );
    expect(result.errors).toEqual([]);
    expect(result.item).toMatchObject({
      row: 2,
      internalSku: 'FIL-1',
      existingId: null,
      data: {
        internalSku: 'FIL-1',
        oemCode: 'ABC-1',
        categoryId: 10n,
        unitMeasureId: 20n,
        manufacturerId: 30n,
        taxId: 40n,
        fitmentType: 'SPECIFIC',
        priceUsd: '8.50',
        costUsd: '4.20',
        isActive: true,
      },
    });
  });

  it('reports every missing field, unknown reference and bad number of the row', () => {
    const result = strategy.validateRow(
      row({
        name: '',
        category_slug: 'nada',
        manufacturer: 'otro',
        price_usd: '8,50',
        fitment_type: 'X',
      }),
      ctx(),
      all,
    );
    expect(result.item).toBeUndefined();
    expect(result.errors.map((e) => `${e.field}:${e.reason}`).sort()).toEqual([
      'category_slug:NOT_FOUND',
      'fitment_type:INVALID',
      'manufacturer:NOT_FOUND',
      'name:REQUIRED',
      'price_usd:INVALID',
    ]);
  });

  it('updates an existing SKU and keeps optional values left empty', () => {
    const result = strategy.validateRow(row({}), ctx(existing()), none);
    expect(result.errors).toEqual([]);
    expect(result.item?.existingId).toBe(99n);
    expect(result.item?.data).not.toHaveProperty('isActive');
    expect(result.item?.data).not.toHaveProperty('costUsd');
    expect(result.item?.data).not.toHaveProperty('fitmentType');
  });

  it('needs pricing permissions to change the price or cost of an existing product', () => {
    const changed = row({ price_usd: '9.00', cost_usd: '5.00' });
    expect(
      strategy
        .validateRow(changed, ctx(existing()), none)
        .errors.map((e) => e.field),
    ).toEqual(['price_usd', 'cost_usd']);
    expect(strategy.validateRow(changed, ctx(existing()), all).errors).toEqual(
      [],
    );
  });

  it('refuses UNIVERSAL on a product that has compatibilities', () => {
    const result = strategy.validateRow(
      row({ fitment_type: 'UNIVERSAL' }),
      ctx(existing({ hasCompatibilities: true })),
      all,
    );
    expect(result.errors).toEqual([
      { row: 2, field: 'fitment_type', reason: 'CONFLICT' },
    ]);
  });
});

describe('ProductsStrategy cross-row checks and plan', () => {
  const item = (
    sku: string,
    line: number,
    existingId: bigint | null = null,
  ): ProductItem => ({
    row: line,
    internalSku: sku,
    existingId,
    data: {} as ProductItem['data'],
  });

  it('marks a SKU repeated in the file', () => {
    expect(
      strategy.crossRowErrors([item('A', 2), item('B', 3), item('A', 4)]),
    ).toEqual([{ row: 4, field: 'internal_sku', reason: 'DUPLICATE' }]);
  });

  it('counts creates and updates', () => {
    expect(
      strategy.plan([item('A', 2), item('B', 3, 7n), item('C', 4)]),
    ).toEqual({
      Product: { create: 2, update: 1 },
    });
  });
});
