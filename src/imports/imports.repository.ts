import type { Tx } from '../common/transaction.js';
import type { ImportBatch } from '../generated/prisma/client.js';
import type {
  ImportStatus,
  ImportSummary,
  ImportType,
  RowError,
} from './imports.rules.js';

export const IMPORTS_REPOSITORY = Symbol('IMPORTS_REPOSITORY');

export interface ImportBatchFilter {
  importType?: string | null;
  status?: ImportStatus | null;
}

export interface NewImportBatch {
  importType: ImportType;
  fileUrl: string;
  fileHash: string;
  uploadedBy: bigint;
}

/** Result of validating the file: REJECTED with errors, or READY with the simulation. */
export interface ValidationOutcome {
  status: 'REJECTED' | 'READY';
  totalRows: number;
  errorRows: number;
  errorReport: RowError[] | null;
  summary: ImportSummary | null;
}

/** Data ImportsService needs. The Prisma implementation is in prisma-imports.repository.ts. */
export interface ImportsRepository {
  create(data: NewImportBatch): Promise<ImportBatch>;
  findById(id: bigint, tx?: Tx): Promise<ImportBatch | null>;
  list(
    filter: ImportBatchFilter,
    skip: number,
    take: number,
  ): Promise<ImportBatch[]>;
  count(filter: ImportBatchFilter): Promise<number>;
  /** An IMPORTED batch with this file hash, if any. */
  findImportedByHash(fileHash: string, tx?: Tx): Promise<ImportBatch | null>;
  /** VALIDATING (or READY when revalidating at approval) to the outcome. */
  saveValidation(id: bigint, outcome: ValidationOutcome): Promise<ImportBatch>;
  lock(tx: Tx, id: bigint): Promise<void>;
  /** READY to APPROVED with the approver; null when it is no longer READY. */
  approve(tx: Tx, id: bigint, approvedBy: bigint): Promise<ImportBatch | null>;
  /** APPROVED to IMPORTED with imported_at and the counts actually written. */
  markImported(
    tx: Tx,
    id: bigint,
    summary: ImportSummary,
    at: Date,
  ): Promise<ImportBatch>;
  /** READY to REJECTED; null when it is no longer READY. */
  reject(tx: Tx, id: bigint): Promise<ImportBatch | null>;
}
