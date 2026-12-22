/**
 * Minimal CSV reader for import templates (PL-19): UTF-8, comma separator, mandatory header,
 * double quotes for fields with commas, quotes or line breaks ("" inside quotes is one quote).
 * Accepts CRLF or LF line ends and an optional UTF-8 BOM. Blank lines are skipped.
 */

export interface CsvTable {
  header: string[];
  /** Data rows with their line number in the file (the header is line 1). */
  rows: { line: number; cells: string[] }[];
}

export class CsvError extends Error {
  constructor(
    readonly line: number,
    readonly reason: 'UNTERMINATED_QUOTE' | 'BAD_QUOTE' | 'EMPTY',
  ) {
    super(`CSV ${reason} at line ${line}`);
  }
}

export function parseCsv(input: string): CsvTable {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let field = '';
  let quoted = false;
  let fieldStarted = false;
  let line = 1;
  let recordLine = 1;

  const endField = () => {
    cells.push(field);
    field = '';
    fieldStarted = false;
  };
  const endRecord = () => {
    endField();
    if (!(cells.length === 1 && cells[0] === ''))
      records.push({ line: recordLine, cells });
    cells = [];
  };

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          const next = text[i + 1];
          if (
            next !== undefined &&
            next !== ',' &&
            next !== '\n' &&
            next !== '\r'
          )
            throw new CsvError(line, 'BAD_QUOTE');
        }
      } else {
        if (c === '\n') line++;
        field += c;
      }
      continue;
    }
    if (c === '"') {
      if (fieldStarted) throw new CsvError(line, 'BAD_QUOTE');
      quoted = true;
      fieldStarted = true;
    } else if (c === ',') {
      endField();
    } else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRecord();
      line++;
      recordLine = line;
    } else {
      field += c;
      fieldStarted = true;
    }
  }
  if (quoted) throw new CsvError(recordLine, 'UNTERMINATED_QUOTE');
  if (field !== '' || cells.length > 0) endRecord();

  const [head, ...rows] = records;
  if (!head) throw new CsvError(1, 'EMPTY');
  return { header: head.cells.map((h) => h.trim().toLowerCase()), rows };
}

/** Quotes a value when it needs it, for the downloadable templates. */
export function csvCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
