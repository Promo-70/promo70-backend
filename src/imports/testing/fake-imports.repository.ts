import { randomUUID } from 'node:crypto';
import type { ImportBatch } from '../../generated/prisma/client.js';
import type {
  ImportBatchFilter,
  ImportsRepository,
  NewImportBatch,
  ValidationOutcome,
} from '../imports.repository.js';
import type { ImportSummary } from '../imports.rules.js';

/** In-memory ImportsRepository for unit tests; snapshot/restore emulate a rolled-back transaction. */
export class FakeImportsRepository implements ImportsRepository {
  batches: ImportBatch[] = [];
  private nextId = 1n;

  snapshot(): ImportBatch[] {
    return structuredClone(this.batches);
  }

  restore(batches: ImportBatch[]): void {
    this.batches = batches;
  }

  create(data: NewImportBatch): Promise<ImportBatch> {
    const now = new Date();
    const batch: ImportBatch = {
      id: this.nextId++,
      publicId: randomUUID(),
      importType: data.importType,
      fileUrl: data.fileUrl,
      fileHash: data.fileHash,
      status: 'VALIDATING',
      totalRows: 0,
      errorRows: 0,
      errorReport: null,
      summary: null,
      uploadedBy: data.uploadedBy,
      approvedBy: null,
      createdAt: now,
      importedAt: null,
      updatedAt: now,
    };
    this.batches.push(batch);
    return Promise.resolve({ ...batch });
  }

  findById(id: bigint): Promise<ImportBatch | null> {
    const batch = this.batches.find((b) => b.id === id);
    return Promise.resolve(batch ? { ...batch } : null);
  }

  list(
    filter: ImportBatchFilter,
    skip: number,
    take: number,
  ): Promise<ImportBatch[]> {
    return Promise.resolve(this.filtered(filter).slice(skip, skip + take));
  }

  count(filter: ImportBatchFilter): Promise<number> {
    return Promise.resolve(this.filtered(filter).length);
  }

  findImportedByHash(fileHash: string): Promise<ImportBatch | null> {
    return Promise.resolve(
      this.batches.find(
        (b) => b.fileHash === fileHash && b.status === 'IMPORTED',
      ) ?? null,
    );
  }

  saveValidation(id: bigint, outcome: ValidationOutcome): Promise<ImportBatch> {
    return Promise.resolve(
      this.patch(id, {
        status: outcome.status,
        totalRows: outcome.totalRows,
        errorRows: outcome.errorRows,
        errorReport:
          outcome.errorReport as unknown as ImportBatch['errorReport'],
        summary: outcome.summary as unknown as ImportBatch['summary'],
      })!,
    );
  }

  lock(): Promise<void> {
    return Promise.resolve();
  }

  approve(
    _tx: unknown,
    id: bigint,
    approvedBy: bigint,
  ): Promise<ImportBatch | null> {
    const batch = this.batches.find((b) => b.id === id && b.status === 'READY');
    return Promise.resolve(
      batch ? this.patch(id, { status: 'APPROVED', approvedBy }) : null,
    );
  }

  markImported(
    _tx: unknown,
    id: bigint,
    summary: ImportSummary,
    at: Date,
  ): Promise<ImportBatch> {
    return Promise.resolve(
      this.patch(id, {
        status: 'IMPORTED',
        importedAt: at,
        summary: summary as unknown as ImportBatch['summary'],
      })!,
    );
  }

  reject(_tx: unknown, id: bigint): Promise<ImportBatch | null> {
    const batch = this.batches.find((b) => b.id === id && b.status === 'READY');
    return Promise.resolve(
      batch ? this.patch(id, { status: 'REJECTED' }) : null,
    );
  }

  private patch(id: bigint, values: Partial<ImportBatch>): ImportBatch | null {
    const batch = this.batches.find((b) => b.id === id);
    if (!batch) return null;
    Object.assign(batch, values, { updatedAt: new Date() });
    return { ...batch };
  }

  private filtered(filter: ImportBatchFilter): ImportBatch[] {
    return this.batches.filter(
      (b) =>
        (!filter.importType || b.importType === filter.importType) &&
        (!filter.status || b.status === filter.status),
    );
  }
}
