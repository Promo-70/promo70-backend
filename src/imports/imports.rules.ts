import { createHash } from 'node:crypto';
import type { CsvTable } from './csv.js';

/** Import kinds (ImportBatch.import_type). */
export const IMPORT_TYPES = [
  'PRODUCTS',
  'CARS',
  'COMPATIBILITIES',
  'PARTNERS',
  'PRICES',
  'INITIAL_STOCK',
] as const;
export type ImportType = (typeof IMPORT_TYPES)[number];

export function isImportType(value: string): value is ImportType {
  return (IMPORT_TYPES as readonly string[]).includes(value);
}

/** Why a cell or a row is wrong. The message is translated when the report is read. */
export type RowReason =
  | 'REQUIRED'
  | 'INVALID'
  | 'TOO_LONG'
  | 'NOT_FOUND'
  | 'DUPLICATE'
  | 'FORBIDDEN'
  | 'CONFLICT';

/** One entry of ImportBatch.error_report. `row` is the line in the file (the header is line 1). */
export interface RowError {
  row: number;
  field: string;
  reason: RowReason;
}

/** Created and updated records per record type, e.g. { Product: { create: 3, update: 1 } }. */
export type ImportSummary = Record<string, { create: number; update: number }>;

export interface TemplateColumn {
  name: string;
  required: boolean;
  description: string;
}

/** A data row by column name, with its line in the file. */
export interface CsvRecord {
  row: number;
  values: Record<string, string>;
}

/**
 * Checks the header against the template and returns the rows by column name, trimmed.
 * Header problems are reported on row 1: a required column missing, an unknown or repeated one.
 * A row with more cells than the header is INVALID on its first extra column.
 */
export function mapRows(
  table: CsvTable,
  columns: readonly TemplateColumn[],
): { records: CsvRecord[]; errors: RowError[] } {
  const errors: RowError[] = [];
  const known = new Set(columns.map((c) => c.name));
  const seen = new Set<string>();
  for (const name of table.header) {
    if (!known.has(name))
      errors.push({ row: 1, field: name || '(empty)', reason: 'INVALID' });
    else if (seen.has(name))
      errors.push({ row: 1, field: name, reason: 'DUPLICATE' });
    seen.add(name);
  }
  for (const c of columns)
    if (c.required && !seen.has(c.name))
      errors.push({ row: 1, field: c.name, reason: 'REQUIRED' });
  if (errors.length > 0) return { records: [], errors };

  const records: CsvRecord[] = [];
  for (const { line, cells } of table.rows) {
    if (cells.length > table.header.length) {
      errors.push({
        row: line,
        field: `column ${table.header.length + 1}`,
        reason: 'INVALID',
      });
      continue;
    }
    const values: Record<string, string> = {};
    table.header.forEach((name, i) => {
      values[name] = (cells[i] ?? '').trim();
    });
    records.push({ row: line, values });
  }
  return { records, errors };
}

/** SHA-256 of the file, hex: the same file is not imported twice (RT-05). */
export function fileHash(content: Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

/** Collects the errors of one row; `fail` records one and returns undefined. */
export class RowCheck {
  readonly errors: RowError[] = [];
  constructor(readonly record: CsvRecord) {}

  fail(field: string, reason: RowReason): undefined {
    this.errors.push({ row: this.record.row, field, reason });
    return undefined;
  }

  /** Trimmed text; REQUIRED when empty and required, TOO_LONG over `max`. Empty optional = null. */
  text(field: string, max: number, required: true): string | undefined;
  text(field: string, max: number, required: false): string | null | undefined;
  text(
    field: string,
    max: number,
    required: boolean,
  ): string | null | undefined {
    const value = this.record.values[field] ?? '';
    if (!value) return required ? this.fail(field, 'REQUIRED') : null;
    if (value.length > max) return this.fail(field, 'TOO_LONG');
    return value;
  }

  /** Decimal with up to `scale` decimals, `min` or more, as text for Prisma.Decimal. Empty optional = null. */
  decimal(
    field: string,
    scale: number,
    required: boolean,
    min = 0,
  ): string | null | undefined {
    const value = (this.record.values[field] ?? '').replace(/\s/g, '');
    if (!value) return required ? this.fail(field, 'REQUIRED') : null;
    const fraction = scale > 0 ? `(\\.\\d{1,${scale}})?` : '';
    const pattern = new RegExp(`^-?\\d{1,16}${fraction}$`);
    if (!pattern.test(value) || Number(value) < min)
      return this.fail(field, 'INVALID');
    return value;
  }

  /** true/false, si/no, 1/0, any case; empty = `fallback`. */
  boolean(field: string, fallback: boolean): boolean | undefined {
    const value = (this.record.values[field] ?? '').toLowerCase();
    if (!value) return fallback;
    if (['true', 'si', 'sí', '1', 'yes'].includes(value)) return true;
    if (['false', 'no', '0'].includes(value)) return false;
    return this.fail(field, 'INVALID');
  }

  /** One of `allowed`, any case; empty = `fallback`. */
  choice<T extends string>(
    field: string,
    allowed: readonly T[],
    fallback: T,
  ): T | undefined {
    const value = (this.record.values[field] ?? '').toUpperCase();
    if (!value) return fallback;
    return (allowed as readonly string[]).includes(value)
      ? (value as T)
      : this.fail(field, 'INVALID');
  }
}

/** Marks every row after the first that repeats `key` within the file as DUPLICATE on `field`. */
export function duplicates<T>(
  items: readonly T[],
  key: (item: T) => string,
  row: (item: T) => number,
  field: string,
): RowError[] {
  const first = new Map<string, number>();
  const errors: RowError[] = [];
  for (const item of items) {
    const k = key(item);
    if (first.has(k))
      errors.push({ row: row(item), field, reason: 'DUPLICATE' });
    else first.set(k, row(item));
  }
  return errors;
}

/** Errors in file order: by row, then by field. */
export function sortErrors(errors: RowError[]): RowError[] {
  return [...errors].sort(
    (a, b) => a.row - b.row || a.field.localeCompare(b.field),
  );
}

/** Batch states (ImportStatus) and the moves the service allows (RT-03). */
export type ImportStatus =
  'VALIDATING' | 'REJECTED' | 'READY' | 'APPROVED' | 'IMPORTED';

export function canApprove(status: ImportStatus): boolean {
  return status === 'READY';
}

export function canReject(status: ImportStatus): boolean {
  return status === 'READY';
}
