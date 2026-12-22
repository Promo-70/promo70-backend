import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  InjectDisk,
  StorageDisk,
  StorageError,
  StorageFileNotFoundError,
} from '@nestjs/storage';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import type {
  ControlQueryRun,
  TechnicalSource,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
import type { Translations } from '../i18n/translations.js';
import { SOURCE_DISK, SOURCE_SIGNER_DISK } from '../storage/storage.options.js';
import {
  SOURCE_INGESTION_GATEWAY,
  type SourceIngestionGateway,
} from './source-ingestion.gateway.js';
import {
  TECHNICAL_SOURCE_REPOSITORY,
  type NewControlQueryRun,
  type TechnicalSourceFilter,
  type TechnicalSourceRepository,
} from './technical-source.repository.js';
import {
  CONTROL_QUERY_COUNT,
  canPublish,
  hasPdfTrailer,
  hitRank,
  isPdfHeader,
  passRate,
  passes,
  sourceData,
  type SourceDataInput,
} from './technical-source.rules.js';

export const TECHNICAL_SOURCE_OPTIONS = Symbol('TECHNICAL_SOURCE_OPTIONS');

export interface TechnicalSourceOptions {
  /** Largest PDF accepted, in bytes (SOURCE_MAX_BYTES). */
  maxBytes: number;
}

export interface UploadInput extends SourceDataInput {
  fileKey?: string | null;
  replacesSourceId?: bigint | null;
}

/** Uploads land here; uploadTechnicalSource moves them under FINAL_PREFIX, so a key is used once. */
const PENDING_PREFIX = 'technical-sources/pending/';
const FINAL_PREFIX = 'technical-sources/';
const PENDING_KEY = /^technical-sources\/pending\/[0-9a-f-]{36}\.pdf$/;
const PDF = 'application/pdf';
/** Bytes read at each end of the file to check the PDF header and end marker. */
const PROBE_BYTES = 1024;
const UPLOAD_EXPIRY = '15m';

/**
 * Controlled intake of the technical sources the assistant cites (SE-04): upload, control queries
 * and publication. A source stays inactive, out of the assistant's reach, until it is published.
 */
@Injectable()
export class TechnicalSourceService {
  private readonly logger = new Logger(TechnicalSourceService.name);

  constructor(
    @Inject(TECHNICAL_SOURCE_REPOSITORY)
    private readonly repo: TechnicalSourceRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Inject(SOURCE_INGESTION_GATEWAY)
    private readonly gateway: SourceIngestionGateway,
    @InjectDisk(SOURCE_DISK) private readonly disk: StorageDisk,
    @InjectDisk(SOURCE_SIGNER_DISK) private readonly signer: StorageDisk,
    @Inject(TECHNICAL_SOURCE_OPTIONS)
    private readonly options: TechnicalSourceOptions,
  ) {}

  list(
    filter: TechnicalSourceFilter,
    skip?: number | null,
    take?: number | null,
  ) {
    const p = page(skip, take);
    return this.repo.list(filter, p.skip, p.take);
  }

  count(filter: TechnicalSourceFilter) {
    return this.repo.count(filter);
  }

  findById(id: bigint) {
    return this.repo.findById(id);
  }

  runs(sourceId: bigint): Promise<ControlQueryRun[]> {
    return this.repo.runs(sourceId);
  }

  /** A presigned PUT for one PDF of `contentLength` bytes, valid 15 minutes. */
  async requestUpload(contentLength: number | null | undefined) {
    if (contentLength == null)
      throw validationError('contentLength', 'REQUIRED');
    if (!Number.isInteger(contentLength) || contentLength <= 0)
      throw fileError('contentLength', 'errors.technicalSource.unreadable');
    if (contentLength > this.options.maxBytes)
      throw this.tooLarge('contentLength');
    const fileKey = `${PENDING_PREFIX}${randomUUID()}.pdf`;
    const signed = await this.storage(() =>
      this.signer.signedUpload(fileKey, {
        contentType: PDF,
        contentLength,
        expiresIn: UPLOAD_EXPIRY,
      }),
    );
    return { fileKey, ...signed };
  }

  /**
   * Checks the uploaded PDF and creates the inactive source with who uploaded it (RF-01, RF-02).
   * A bad file is deleted and nothing is written; if the row fails, the stored file is deleted.
   */
  async upload(
    input: UploadInput,
    actor: AuditActor,
  ): Promise<TechnicalSource> {
    const data = sourceData(input);
    const fileKey = input.fileKey?.trim();
    if (!fileKey) throw validationError('fileKey', 'REQUIRED');
    if (!PENDING_KEY.test(fileKey)) throw validationError('fileKey', 'INVALID');

    const replacesSourceId = input.replacesSourceId ?? null;
    if (replacesSourceId != null) {
      const replaced = await this.repo.findById(replacesSourceId);
      if (!replaced || replaced.retiredAt)
        throw validationError('replacesSourceId', 'INVALID');
      if (await this.repo.findReplacementOf(replacesSourceId))
        throw alreadyReplaced();
    }
    if (await this.repo.findByTitleVersion(data.title, data.version))
      throw versionTaken();

    await this.checkFile(fileKey);
    const storedKey = `${FINAL_PREFIX}${randomUUID()}.pdf`;
    await this.storage(() => this.disk.move(fileKey, storedKey));

    let source: TechnicalSource;
    try {
      source = await this.transactions.run(async (tx) => {
        const created = await this.repo.create(tx, {
          ...data,
          fileUrl: storedKey,
          replacesSourceId,
          uploadedBy: actor.userId,
        });
        if (replacesSourceId != null)
          await this.repo.copyControlQueries(
            tx,
            replacesSourceId,
            created.id,
            actor.userId,
          );
        await this.audit.record(
          actor,
          {
            action: 'CREATE',
            entityName: 'TechnicalSource',
            entityPublicId: created.publicId,
            newValues: created,
          },
          tx,
        );
        return created;
      });
    } catch (error) {
      await this.disk
        .delete(storedKey)
        .catch((e: unknown) =>
          this.logger.error(
            `Could not delete ${storedKey} after a failed upload: ${message(e)}`,
          ),
        );
      throw uniqueConflict(error) ?? error;
    }

    void this.gateway
      .ingest({ id: source.id, fileKey: storedKey })
      .catch((e: unknown) =>
        this.logger.error(
          `Indexing of technical source ${source.id} failed: ${message(e)}`,
        ),
      );
    return source;
  }

  /**
   * Runs the 20 control queries of the source through the indexing gateway and stores each
   * result before anything is published (RF-03). Any other number of queries is refused.
   */
  async runControlQueries(sourceId: bigint) {
    const source = await this.repo.findById(sourceId);
    if (!source) throw notFoundError();
    assertPublishable(source);
    const queries = await this.repo.controlQueries(sourceId);
    if (queries.length !== CONTROL_QUERY_COUNT)
      throw new GraphQLError(
        t('errors.technicalSource.wrongQueryCount', {
          args: { expected: CONTROL_QUERY_COUNT, found: queries.length },
        }),
        {
          extensions: {
            code: 'CONFLICT',
            details: { field: 'controlQueries' },
          },
        },
      );

    const runBatchId = randomUUID();
    const embeddingModel = this.gateway.embeddingModel;
    const rows: NewControlQueryRun[] = [];
    for (const query of queries) {
      const rank = hitRank(
        query,
        await this.gateway.search(query.question, sourceId),
      );
      rows.push({
        controlQueryId: query.id,
        technicalSourceId: sourceId,
        runBatchId,
        embeddingModel,
        hitRank: rank,
        passed: passes(rank),
      });
    }
    const runs = await this.transactions.run((tx) =>
      this.repo.insertRuns(tx, rows),
    );
    return {
      runBatchId,
      embeddingModel,
      total: runs.length,
      passed: passRate(runs),
      canPublish: canPublish(runs),
      runs,
    };
  }

  /**
   * Publishes the source when its newest run has at least 18 of 20 hits (RF-04). In the same
   * transaction the source it replaces is retired and its fragments leave the search (RF-05).
   */
  publish(sourceId: bigint, actor: AuditActor): Promise<TechnicalSource> {
    return this.transactions.run(async (tx) => {
      await this.repo.lock(tx, sourceId);
      const source = await this.repo.findById(sourceId, tx);
      if (!source) throw notFoundError();
      assertPublishable(source);

      const runs = await this.repo.latestRun(tx, sourceId);
      if (!canPublish(runs))
        throw new GraphQLError(
          t('errors.technicalSource.controlNotPassed', {
            args: { passed: passRate(runs), total: runs.length },
          }),
          {
            extensions: {
              code: 'CONFLICT',
              details: { field: 'controlQueries' },
            },
          },
        );

      const now = new Date();
      const published = await this.repo.publish(
        tx,
        sourceId,
        actor.userId,
        now,
      );
      if (!published) throw alreadyPublished();
      await this.audit.record(
        actor,
        {
          action: 'PUBLISH',
          entityName: 'TechnicalSource',
          entityPublicId: published.publicId,
          oldValues: source,
          newValues: published,
        },
        tx,
      );

      if (source.replacesSourceId != null) {
        await this.repo.lock(tx, source.replacesSourceId);
        const before = await this.repo.findById(source.replacesSourceId, tx);
        const retired = await this.repo.retire(
          tx,
          source.replacesSourceId,
          now,
        );
        if (before && retired) {
          await this.repo.deactivateChunks(tx, retired.id);
          await this.audit.record(
            actor,
            {
              action: 'UPDATE',
              entityName: 'TechnicalSource',
              entityPublicId: retired.publicId,
              oldValues: before,
              newValues: retired,
              reason: t('errors.technicalSource.replacedBy', {
                args: { title: published.title, version: published.version },
              }),
            },
            tx,
          );
        }
      }
      return published;
    });
  }

  /** Header, end marker and size of the uploaded file; a bad file is deleted (RF-02). */
  private async checkFile(fileKey: string): Promise<void> {
    let size: number;
    try {
      size = (await this.disk.stat(fileKey)).size;
    } catch (error) {
      if (error instanceof StorageFileNotFoundError)
        throw fileError('fileKey', 'errors.technicalSource.fileMissing');
      throw storageUnavailable(error);
    }

    let reason: GraphQLError | null = null;
    if (size === 0)
      reason = fileError('file', 'errors.technicalSource.unreadable');
    else if (size > this.options.maxBytes) reason = this.tooLarge('file');
    else if (
      !isPdfHeader(await this.read(fileKey, { start: 0, end: PROBE_BYTES - 1 }))
    )
      reason = fileError('file', 'errors.technicalSource.unsupportedFormat');
    else if (!hasPdfTrailer(await this.read(fileKey, { suffix: PROBE_BYTES })))
      reason = fileError('file', 'errors.technicalSource.unreadable');

    if (reason) {
      await this.disk
        .delete(fileKey)
        .catch((e: unknown) =>
          this.logger.warn(
            `Could not delete rejected ${fileKey}: ${message(e)}`,
          ),
        );
      throw reason;
    }
  }

  private async read(
    key: string,
    range: { start: number; end: number } | { suffix: number },
  ): Promise<Buffer> {
    const download = await this.storage(() => this.disk.get(key, { range }));
    return collect(download.body);
  }

  private tooLarge(field: string): GraphQLError {
    return fileError(field, 'errors.technicalSource.tooLarge', {
      maxMb: Math.floor(this.options.maxBytes / (1024 * 1024)),
    });
  }

  /** Storage failures other than a missing file answer SERVICE_UNAVAILABLE. */
  private async storage<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof StorageFileNotFoundError)
        throw fileError('fileKey', 'errors.technicalSource.fileMissing');
      throw storageUnavailable(error);
    }
  }
}

function assertPublishable(source: TechnicalSource): void {
  if (source.retiredAt)
    throw conflictError(
      'technicalSourceId',
      t('errors.technicalSource.retired'),
    );
  if (source.isActive) throw alreadyPublished();
}

function alreadyPublished(): GraphQLError {
  return conflictError(
    'technicalSourceId',
    t('errors.technicalSource.alreadyPublished'),
  );
}

function alreadyReplaced(): GraphQLError {
  return conflictError(
    'replacesSourceId',
    t('errors.technicalSource.alreadyReplaced'),
  );
}

function versionTaken(): GraphQLError {
  return conflictError('version', t('errors.technicalSource.versionTaken'));
}

/** P2002 on (title, version) or on replaces_source_id, from two uploads at once. */
function uniqueConflict(error: unknown): GraphQLError | null {
  if ((error as { code?: unknown } | null)?.code !== 'P2002') return null;
  const meta = JSON.stringify((error as { meta?: unknown }).meta ?? {});
  return meta.includes('replaces') ? alreadyReplaced() : versionTaken();
}

/** VAL-001 INVALID on a file field, with the reason in the message (RF-02). */
function fileError(
  field: string,
  key: `errors.technicalSource.${keyof Translations['errors']['technicalSource']}`,
  args?: Record<string, unknown>,
): GraphQLError {
  return new GraphQLError(t(key, args ? { args } : undefined), {
    extensions: { code: 'VAL-001', details: { field, reason: 'INVALID' } },
  });
}

function storageUnavailable(error: unknown): GraphQLError {
  if (error instanceof GraphQLError) return error;
  const cause = error instanceof StorageError ? error.message : message(error);
  return new GraphQLError(t('errors.technicalSource.storageUnavailable'), {
    extensions: { code: 'SERVICE_UNAVAILABLE' },
    originalError: new Error(cause),
  });
}

async function collect(body: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
