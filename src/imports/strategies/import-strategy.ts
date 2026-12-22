import type { Tx } from '../../common/transaction.js';
import type {
  CsvRecord,
  ImportSummary,
  ImportType,
  RowError,
  TemplateColumn,
} from '../imports.rules.js';

export const IMPORT_STRATEGIES = Symbol('IMPORT_STRATEGIES');

/** Permission check for the uploader, e.g. pricing.price.update to change a price. */
export type Can = (permission: string) => boolean;

export interface RowResult<Item> {
  item?: Item;
  errors: RowError[];
}

/**
 * One import type (PL-19 RT-01): the template columns, how a row is checked and how the rows are
 * written. `load` reads every reference the file names with one query per kind (RT-06), so
 * `validateRow` and `plan` touch no database. `apply` runs inside the import transaction.
 */
export interface ImportStrategy<Ctx = unknown, Item = unknown> {
  readonly type: ImportType;
  /** Permission to create a batch of this type, besides imports.batch.create (RT-09). */
  readonly permission: string;
  readonly columns: readonly TemplateColumn[];
  /** Example row of the downloadable template. */
  readonly example: Readonly<Record<string, string>>;
  load(records: readonly CsvRecord[], db: Tx): Promise<Ctx>;
  validateRow(record: CsvRecord, ctx: Ctx, can: Can): RowResult<Item>;
  /** Errors that involve several rows, such as the same key twice in the file. */
  crossRowErrors(items: readonly Item[]): RowError[];
  /** Records the file would create and update, without writing (RF-02). */
  plan(items: readonly Item[]): ImportSummary;
  apply(items: readonly Item[], tx: Tx): Promise<ImportSummary>;
}
