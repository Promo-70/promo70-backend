import { parseCsv } from './csv.js';
import {
  canApprove,
  canReject,
  duplicates,
  fileHash,
  mapRows,
  RowCheck,
  sortErrors,
  type TemplateColumn,
} from './imports.rules.js';

const COLUMNS: TemplateColumn[] = [
  { name: 'sku', required: true, description: '' },
  { name: 'price', required: true, description: '' },
  { name: 'note', required: false, description: '' },
];

describe('mapRows', () => {
  it('maps rows by column name and trims values; optional columns may be missing', () => {
    const { records, errors } = mapRows(
      parseCsv('SKU, price\n A-1 , 2.50\n'),
      COLUMNS,
    );
    expect(errors).toEqual([]);
    expect(records).toEqual([
      { row: 2, values: { sku: 'A-1', price: '2.50' } },
    ]);
  });

  it('reports header problems on row 1', () => {
    const { errors } = mapRows(parseCsv('sku,sku,color\n1,2,3\n'), COLUMNS);
    expect(errors).toEqual([
      { row: 1, field: 'sku', reason: 'DUPLICATE' },
      { row: 1, field: 'color', reason: 'INVALID' },
      { row: 1, field: 'price', reason: 'REQUIRED' },
    ]);
  });

  it('reports a row with extra cells', () => {
    const { records, errors } = mapRows(
      parseCsv('sku,price\n1,2,3\n4,5\n'),
      COLUMNS,
    );
    expect(errors).toEqual([{ row: 2, field: 'column 3', reason: 'INVALID' }]);
    expect(records).toHaveLength(1);
  });
});

describe('RowCheck', () => {
  const check = (values: Record<string, string>) =>
    new RowCheck({ row: 5, values });

  it('validates text, decimals, booleans and choices', () => {
    const c = check({
      a: 'x',
      n: '12.345',
      b: 'sí',
      t: 'universal',
      long: 'abcdef',
      neg: '-1',
    });
    expect(c.text('a', 10, true)).toBe('x');
    expect(c.text('missing', 10, false)).toBeNull();
    expect(c.decimal('n', 3, true)).toBe('12.345');
    expect(c.boolean('b', false)).toBe(true);
    expect(c.choice('t', ['SPECIFIC', 'UNIVERSAL'] as const, 'SPECIFIC')).toBe(
      'UNIVERSAL',
    );
    expect(c.errors).toEqual([]);

    expect(c.text('missing', 10, true)).toBeUndefined();
    expect(c.text('long', 3, true)).toBeUndefined();
    expect(c.decimal('n', 2, true)).toBeUndefined();
    expect(c.decimal('neg', 2, true)).toBeUndefined();
    expect(c.decimal('a', 2, true)).toBeUndefined();
    expect(c.boolean('a', true)).toBeUndefined();
    expect(c.errors.map((e) => [e.row, e.field, e.reason])).toEqual([
      [5, 'missing', 'REQUIRED'],
      [5, 'long', 'TOO_LONG'],
      [5, 'n', 'INVALID'],
      [5, 'neg', 'INVALID'],
      [5, 'a', 'INVALID'],
      [5, 'a', 'INVALID'],
    ]);
  });
});

describe('helpers', () => {
  it('marks repeated keys after the first', () => {
    const items = [
      { k: 'A', row: 2 },
      { k: 'B', row: 3 },
      { k: 'A', row: 4 },
    ];
    expect(
      duplicates(
        items,
        (i) => i.k,
        (i) => i.row,
        'sku',
      ),
    ).toEqual([{ row: 4, field: 'sku', reason: 'DUPLICATE' }]);
  });

  it('sorts errors by row and field', () => {
    expect(
      sortErrors([
        { row: 3, field: 'b', reason: 'INVALID' },
        { row: 2, field: 'z', reason: 'INVALID' },
        { row: 3, field: 'a', reason: 'INVALID' },
      ]).map((e) => `${e.row}${e.field}`),
    ).toEqual(['2z', '3a', '3b']);
  });

  it('hashes the same bytes the same way', () => {
    expect(fileHash(Buffer.from('a,b\n'))).toBe(fileHash(Buffer.from('a,b\n')));
    expect(fileHash(Buffer.from('a,b\n'))).not.toBe(
      fileHash(Buffer.from('a,c\n')),
    );
  });

  it('approves and rejects only READY batches', () => {
    expect(canApprove('READY')).toBe(true);
    expect(canApprove('REJECTED')).toBe(false);
    expect(canApprove('IMPORTED')).toBe(false);
    expect(canReject('READY')).toBe(true);
    expect(canReject('APPROVED')).toBe(false);
  });
});
