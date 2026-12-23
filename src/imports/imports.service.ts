import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  InjectDisk,
  StorageDisk,
  StorageFileNotFoundError,
} from '@nestjs/storage';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import type { ImportBatch } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import type { Translations } from '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SOURCE_DISK, SOURCE_SIGNER_DISK } from '../storage/storage.options.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import { CsvError, parseCsv, toCsv } from './csv.js';
import {
  IMPORTS_REPOSITORY,
  type ImportBatchFilter,
  type ImportsRepository,
  type ValidationOutcome,
} from './imports.repository.js';
import {
  canApprove,
  canReject,
  fileHash,
  isImportType,
  mapRows,
  sortErrors,
  type ImportStatus,
  type ImportType,
  type RowError,
} from './imports.rules.js';
import {
  IMPORT_STRATEGIES,
  type Can,
  type ImportStrategy,
} from './strategies/import-strategy.js';

export const IMPORTS_OPTIONS = Symbol('IMPORTS_OPTIONS');

export interface ImportsOptions {
  /** Largest CSV accepted, in bytes (IMPORT_MAX_BYTES). */
  maxBytes: number;
  /** Longest the import transaction may run (IMPORT_TRANSACTION_TIMEOUT_MS). */
  transactionTimeoutMs: number;
}

export interface CreateBatchInput {
  importType?: string | null;
  fileKey?: string | null;
}

const PENDING_PREFIX = 'imports/pending/';
const FINAL_PREFIX = 'imports/';
const PENDING_KEY = /^imports\/pending\/[0-9a-f-]{36}\.csv$/;
const CSV = 'text/csv';
const UPLOAD_EXPIRY = '15m';

type ErrorKey =
  `errors.imports.${Exclude<keyof Translations['errors']['imports'], 'rowReason'>}`;

/** The file no longer passes at approval time: the batch goes back to REJECTED with the new report. */
class RevalidationFailed extends GraphQLError {
  constructor(readonly outcome: ValidationOutcome) {
    super('Import rows no longer valid');
  }
}

/**
 * Template imports (PL-19): every row is validated and nothing is written until a responsible person
 * approves; then the whole file is written in one transaction with its audit entries (RF-03).
 * Upserts by natural key and the file hash keep a second import of the same file from duplicating.
 */
@Injectable()
export class ImportsService {
  private readonly logger = new Logger(ImportsService.name);
  private readonly strategies: Map<ImportType, ImportStrategy>;

  constructor(
    @Inject(IMPORTS_REPOSITORY) private readonly repo: ImportsRepository,
    @Inject(IMPORT_STRATEGIES) strategies: ImportStrategy[],
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly parameters: SystemParameterService,
    private readonly prisma: PrismaService,
    @InjectDisk(SOURCE_DISK) private readonly disk: StorageDisk,
    @InjectDisk(SOURCE_SIGNER_DISK) private readonly signer: StorageDisk,
    @Inject(IMPORTS_OPTIONS) private readonly options: ImportsOptions,
  ) {
    this.strategies = new Map(strategies.map((s) => [s.type, s]));
  }

  list(filter: ImportBatchFilter, skip?: number | null, take?: number | null) {
    const p = page(skip, take);
    return this.repo.list(filter, p.skip, p.take);
  }

  count(filter: ImportBatchFilter) {
    return this.repo.count(filter);
  }

  findById(id: bigint) {
    return this.repo.findById(id);
  }

  /** Row errors of a batch, in file order, paginated. */
  errors(
    batch: ImportBatch,
    skip?: number | null,
    take?: number | null,
  ): RowError[] {
    const p = page(skip, take);
    const report = Array.isArray(batch.errorReport)
      ? (batch.errorReport as unknown as RowError[])
      : [];
    return report.slice(p.skip, p.skip + p.take);
  }

  /** Columns of the type's template and a CSV with the header and an example row (RF-05). */
  template(importType: string | null | undefined) {
    const strategy = this.strategy(importType);
    const names = strategy.columns.map((c) => c.name);
    return {
      importType: strategy.type,
      columns: strategy.columns,
      csv: toCsv([names, names.map((n) => strategy.example[n] ?? '')]),
    };
  }

  /** A presigned PUT for one CSV of `contentLength` bytes, valid 15 minutes. */
  async requestUpload(contentLength: number | null | undefined) {
    if (contentLength == null)
      throw validationError('contentLength', 'REQUIRED');
    if (
      !Number.isInteger(contentLength) ||
      contentLength <= 0 ||
      contentLength > this.options.maxBytes
    )
      throw validationError('contentLength', 'INVALID');
    const fileKey = `${PENDING_PREFIX}${randomUUID()}.csv`;
    const signed = await this.storage(() =>
      this.signer.signedUpload(fileKey, {
        contentType: CSV,
        contentLength,
        expiresIn: UPLOAD_EXPIRY,
      }),
    );
    return { fileKey, ...signed };
  }

  /**
   * Registers the batch in VALIDATING, validates every row and leaves it REJECTED with the errors by
   * row and field, or READY with the simulation (RF-01, RF-02). Nothing else is written.
   */
  async create(
    input: CreateBatchInput,
    actor: AuditActor,
    can: Can,
  ): Promise<ImportBatch> {
    const strategy = this.strategy(input.importType);
    if (!can(strategy.permission))
      throw new GraphQLError(t('errors.imports.typeForbidden'), {
        extensions: { code: 'FORBIDDEN', details: { field: 'importType' } },
      });
    const fileKey = input.fileKey?.trim();
    if (!fileKey) throw validationError('fileKey', 'REQUIRED');
    if (!PENDING_KEY.test(fileKey)) throw validationError('fileKey', 'INVALID');

    const content = await this.storage(() => this.disk.getBuffer(fileKey));
    if (content.length > this.options.maxBytes) {
      await this.discard(fileKey);
      throw fileError('errors.imports.tooLarge');
    }
    const hash = fileHash(content);
    if (await this.repo.findImportedByHash(hash)) {
      await this.discard(fileKey);
      throw conflictError('fileKey', t('errors.imports.alreadyImported'));
    }

    const storedKey = `${FINAL_PREFIX}${randomUUID()}.csv`;
    await this.storage(() => this.disk.move(fileKey, storedKey));
    const batch = await this.repo.create({
      importType: strategy.type,
      fileUrl: storedKey,
      fileHash: hash,
      uploadedBy: actor.userId,
    });
    const { outcome } = await this.validate(
      strategy,
      content,
      this.prisma as unknown as Tx,
      can,
    );
    return this.repo.saveValidation(batch.id, outcome);
  }

  /**
   * READY to APPROVED to IMPORTED in one transaction (RF-03, RT-03). The rows are validated again
   * against the current data: if any fails, nothing is written and the batch goes back to REJECTED.
   */
  async approve(
    id: bigint,
    reason: string | null | undefined,
    actor: AuditActor,
    can: Can,
  ): Promise<ImportBatch> {
    const text = decisionReason(reason);
    const batch = await this.repo.findById(id);
    if (!batch) throw notFoundError();
    if (!canApprove(batch.status as ImportStatus)) throw notReady();
    const strategy = this.strategy(batch.importType);
    const content = await this.storage(() =>
      this.disk.getBuffer(batch.fileUrl),
    );

    try {
      return await this.transactions.run(
        async (tx) => {
          await this.repo.lock(tx, id);
          const current = await this.repo.findById(id, tx);
          if (!current || !canApprove(current.status as ImportStatus))
            throw notReady();
          if (
            current.fileHash &&
            (await this.repo.findImportedByHash(current.fileHash, tx))
          )
            throw conflictError('fileKey', t('errors.imports.alreadyImported'));

          const { outcome, items } = await this.validate(
            strategy,
            content,
            tx,
            can,
          );
          if (outcome.status === 'REJECTED')
            throw new RevalidationFailed(outcome);

          const approved = await this.repo.approve(tx, id, actor.userId);
          if (!approved) throw notReady();
          await this.audit.record(
            actor,
            {
              action: 'APPROVE',
              entityName: 'ImportBatch',
              entityPublicId: approved.publicId,
              oldValues: { status: current.status },
              newValues: {
                status: approved.status,
                approvedBy: approved.approvedBy,
              },
              reason: text,
            },
            tx,
          );

          const summary = await strategy.apply(items, tx);
          const imported = await this.repo.markImported(
            tx,
            id,
            summary,
            new Date(),
          );
          await this.audit.record(
            actor,
            {
              action: 'IMPORT',
              entityName: 'ImportBatch',
              entityPublicId: imported.publicId,
              newValues: {
                importType: imported.importType,
                fileUrl: imported.fileUrl,
                totalRows: imported.totalRows,
                summary,
              },
            },
            tx,
          );
          return imported;
        },
        { timeoutMs: this.options.transactionTimeoutMs },
      );
    } catch (error) {
      if (error instanceof RevalidationFailed)
        return this.repo.saveValidation(id, error.outcome);
      throw error;
    }
  }

  /** READY to REJECTED by the responsible person, with a reason. A rejected batch is not reopened. */
  async reject(
    id: bigint,
    reason: string | null | undefined,
    actor: AuditActor,
  ): Promise<ImportBatch> {
    const text = decisionReason(reason);
    return this.transactions.run(async (tx) => {
      await this.repo.lock(tx, id);
      const current = await this.repo.findById(id, tx);
      if (!current) throw notFoundError();
      if (!canReject(current.status as ImportStatus)) throw notReady();
      const rejected = await this.repo.reject(tx, id);
      if (!rejected) throw notReady();
      await this.audit.record(
        actor,
        {
          action: 'REJECT',
          entityName: 'ImportBatch',
          entityPublicId: rejected.publicId,
          oldValues: { status: current.status },
          newValues: { status: rejected.status },
          reason: text,
        },
        tx,
      );
      return rejected;
    });
  }

  /** Reads, checks and plans every row without writing. `db` is a transaction at approval time. */
  private async validate(
    strategy: ImportStrategy,
    content: Buffer,
    db: Tx,
    can: Can,
  ) {
    const rejected = (errors: RowError[], totalRows: number) => ({
      outcome: {
        status: 'REJECTED' as const,
        totalRows,
        errorRows: new Set(errors.map((e) => e.row)).size,
        errorReport: sortErrors(errors),
        summary: null,
      },
      items: [] as unknown[],
    });

    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(content);
    } catch {
      return rejected([{ row: 1, field: 'file', reason: 'INVALID' }], 0);
    }
    let table: ReturnType<typeof parseCsv>;
    try {
      table = parseCsv(text);
    } catch (error) {
      if (error instanceof CsvError)
        return rejected(
          [{ row: error.line, field: 'file', reason: 'INVALID' }],
          0,
        );
      throw error;
    }

    const totalRows = table.rows.length;
    if (totalRows === 0)
      return rejected([{ row: 1, field: 'file', reason: 'REQUIRED' }], 0);
    const maxRows = await this.parameters.get('IMPORT_MAX_ROWS');
    if (totalRows > maxRows)
      return rejected(
        [{ row: 1, field: 'file', reason: 'TOO_LONG' }],
        totalRows,
      );

    const mapped = mapRows(table, strategy.columns);
    const errors = [...mapped.errors];
    if (errors.length === 0 || mapped.records.length > 0) {
      const ctx = await strategy.load(mapped.records, db);
      const items: unknown[] = [];
      for (const record of mapped.records) {
        const result = strategy.validateRow(record, ctx, can);
        errors.push(...result.errors);
        if (result.item !== undefined) items.push(result.item);
      }
      errors.push(...strategy.crossRowErrors(items));
      if (errors.length === 0)
        return {
          outcome: {
            status: 'READY' as const,
            totalRows,
            errorRows: 0,
            errorReport: null,
            summary: strategy.plan(items),
          },
          items,
        };
    }
    return rejected(errors, totalRows);
  }

  private strategy(importType: string | null | undefined): ImportStrategy {
    const type = importType?.trim().toUpperCase();
    if (!type) throw validationError('importType', 'REQUIRED');
    const strategy = isImportType(type) ? this.strategies.get(type) : undefined;
    if (!strategy) throw validationError('importType', 'INVALID');
    return strategy;
  }

  private async discard(key: string) {
    await this.disk
      .delete(key)
      .catch((e: unknown) =>
        this.logger.warn(
          `Could not delete ${key}: ${e instanceof Error ? e.message : String(e)}`,
        ),
      );
  }

  private async storage<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof GraphQLError) throw error;
      if (error instanceof StorageFileNotFoundError)
        throw fileError('errors.imports.fileMissing', 'fileKey');
      throw new GraphQLError(t('errors.imports.storageUnavailable'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
        originalError: error instanceof Error ? error : undefined,
      });
    }
  }
}

function notReady(): GraphQLError {
  return conflictError('status', t('errors.imports.notReady'));
}

function fileError(key: ErrorKey, field = 'file'): GraphQLError {
  return new GraphQLError(t(key), {
    extensions: { code: 'VAL-001', details: { field, reason: 'INVALID' } },
  });
}

/** Reason of an approval or rejection: required (RN-18), up to 500 characters. */
function decisionReason(raw: string | null | undefined): string {
  const text = raw?.trim();
  if (!text) throw validationError('reason', 'REQUIRED');
  if (text.length > 500) throw validationError('reason', 'INVALID');
  return text;
}
