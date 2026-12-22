import { CsvError, parseCsv, toCsv } from './csv.js';

describe('parseCsv', () => {
  it('reads a header and rows with their line numbers', () => {
    expect(parseCsv('A,b\r\n1,2\r\n\r\n3,4')).toEqual({
      header: ['a', 'b'],
      rows: [
        { line: 2, cells: ['1', '2'] },
        { line: 4, cells: ['3', '4'] },
      ],
    });
  });

  it('handles quotes, commas, doubled quotes, line breaks and a BOM', () => {
    const table = parseCsv(
      '\uFEFFname,desc\n"Filtro, aceite","dice ""hola""\nsegunda"\nx,y\n',
    );
    expect(table.header).toEqual(['name', 'desc']);
    expect(table.rows[0]).toEqual({
      line: 2,
      cells: ['Filtro, aceite', 'dice "hola"\nsegunda'],
    });
    expect(table.rows[1]).toEqual({ line: 4, cells: ['x', 'y'] });
  });

  it('keeps empty cells', () => {
    expect(parseCsv('a,b,c\n1,,3\n').rows[0].cells).toEqual(['1', '', '3']);
  });

  it.each([
    ['a\n"abierto', 'UNTERMINATED_QUOTE'],
    ['a\n"x"y', 'BAD_QUOTE'],
    ['a\nx"y', 'BAD_QUOTE'],
    ['', 'EMPTY'],
  ])('rejects %j', (text, reason) => {
    expect(() => parseCsv(text)).toThrow(CsvError);
    try {
      parseCsv(text);
    } catch (error) {
      expect((error as CsvError).reason).toBe(reason);
    }
  });

  it('writes CSV that reads back the same', () => {
    const csv = toCsv([
      ['a', 'b'],
      ['x, y', 'dice "z"'],
    ]);
    expect(parseCsv(csv).rows[0].cells).toEqual(['x, y', 'dice "z"']);
  });
});
