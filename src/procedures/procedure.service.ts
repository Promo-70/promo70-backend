import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  ASSISTANT_GATEWAY,
  type AssistantGateway,
} from '../assistant/assistant.gateway.js';
import type { AuditActor } from '../common/audit.js';
import { conflictError } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { validationError } from '../common/validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import type { SalesChannel } from '../generated/prisma/enums.js';
import '../i18n/translations.js';
import {
  PROCEDURE_INDEXING_GATEWAY,
  type ProcedureIndexingGateway,
} from './procedure-indexing.gateway.js';
import {
  PROCEDURE_REPOSITORY,
  type ProcedureDocumentDetailRow,
  type ProcedureDocumentSummaryRow,
  type ProcedureRepository,
  type ProcedureVersionRow,
  type SupervisedPracticeRow,
} from './procedure.repository.js';
import {
  allCitationsAuthorized,
  filterAuthorizedCitations,
  procedurePage,
  validateAskProcedureText,
  validateProcedureFilter,
  validatePublishProcedureInput,
  validateRecordPracticeInput,
  scopeHonoured,
  type CitedChunkInput,
  type ProcedureFilterInput,
  type PublishProcedureInput,
  type RecordPracticeInput,
} from './procedure.rules.js';
import type { ProcedureAssistantAnswer } from './procedure.types.js';

const GATEWAY_TIMEOUT_MS = 10_000;

/**
 * P2002 on one of the ProcedureDocument unique indexes: another publication of the same code won
 * the race. Prisma reports the index name or its columns depending on the adapter.
 */
export function isProcedureVersionConflict(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  ) {
    return false;
  }
  const meta = JSON.stringify(error.meta ?? {});
  if (/procedimiento_(vigente_unico|version_unica)/.test(meta)) return true;
  return /ProcedureDocument/.test(meta) && /\bcode\b/.test(meta);
}

@Injectable()
export class ProcedureService {
  private readonly logger = new Logger(ProcedureService.name);

  constructor(
    @Inject(PROCEDURE_REPOSITORY) private readonly repo: ProcedureRepository,
    @Inject(ASSISTANT_GATEWAY) private readonly gateway: AssistantGateway,
    @Optional()
    @Inject(PROCEDURE_INDEXING_GATEWAY)
    private readonly indexing?: ProcedureIndexingGateway,
  ) {}

  async list(
    userId: bigint,
    canManage: boolean,
    filter?: ProcedureFilterInput | null,
    skip?: number | null,
    take?: number | null,
  ): Promise<ProcedureDocumentSummaryRow[]> {
    const validFilter = validateProcedureFilter(filter);
    const page = procedurePage(skip, take);
    return this.repo.listAccessible(userId, canManage, validFilter, page);
  }

  /**
   * Returns document detail if current and authorized; otherwise throws `NOT_FOUND`
   * so unauthorized callers cannot distinguish restricted documents from nonexistent ones (RF-02).
   */
  async detail(
    userId: bigint,
    canManage: boolean,
    id: bigint,
  ): Promise<ProcedureDocumentDetailRow> {
    const doc = await this.repo.findAccessibleById(userId, canManage, id);
    if (!doc) {
      throw new GraphQLError(t('errors.procedures.notFound'), {
        extensions: { code: 'NOT_FOUND' },
      });
    }
    return doc;
  }

  /**
   * Queries the internal assistant scoped strictly to the documents the user's roles
   * are allowed to view, and revalidates every cited chunk before returning (TH-01 RT-03).
   */
  async askAssistant(params: {
    userId: bigint;
    canManage: boolean;
    text: string;
    locale: string;
    traceId: string;
    channel?: SalesChannel;
  }): Promise<ProcedureAssistantAnswer> {
    const text = validateAskProcedureText(params.text);
    const channel: SalesChannel = params.channel ?? 'WEB';
    const startedAt = Date.now();

    const allowedDocs = await this.repo.findAccessibleDocumentRefs(
      params.userId,
      params.canManage,
    );
    if (allowedDocs.length === 0) {
      const recorded = await this.repo.recordAssistantQuery({
        userId: params.userId,
        channel,
        inputText: text,
        status: 'ABSTAIN',
        candidates: { citations: [] },
        traceId: params.traceId,
        responseMs: Date.now() - startedAt,
      });
      return {
        queryPublicId: recorded.publicId,
        status: 'ABSTAIN',
        answer: null,
        message: t('errors.procedures.abstain'),
        citations: [],
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GATEWAY_TIMEOUT_MS);

    try {
      const allowedPublicIds = allowedDocs.map((d) => d.publicId);
      const gwRes = await this.gateway.queryProcedures({
        text,
        locale: params.locale,
        allowedProcedureDocumentIds: allowedPublicIds,
        signal: controller.signal,
      });

      const rawCitations: CitedChunkInput[] = gwRes.citations ?? [];
      const chunkPublicIds = [
        ...new Set(rawCitations.map((c) => c.knowledgeChunkPublicId)),
      ];
      const authorizedChunks = await this.repo.findActiveChunksByPublicIds(
        chunkPublicIds,
        allowedDocs.map((d) => d.id),
      );
      const authorizedMap = new Map(
        authorizedChunks.map((chunk) => [chunk.knowledgeChunkPublicId, chunk]),
      );
      const citations = filterAuthorizedCitations(rawCitations, authorizedMap);

      // The answer text may draw on every chunk the gateway retrieved, so it is only trusted when
      // the gateway confirms the allowlist and every citation survives revalidation (TH-01 RT-03).
      const hasAnswer =
        gwRes.status === 'ANSWER' &&
        citations.length > 0 &&
        allCitationsAuthorized(rawCitations, authorizedMap) &&
        scopeHonoured(gwRes.appliedProcedureDocumentIds, allowedPublicIds);
      const status = hasAnswer ? 'ANSWER' : 'ABSTAIN';
      if (gwRes.status === 'ANSWER' && !hasAnswer) {
        this.logger.warn(
          `Procedure assistant answer discarded: scope or citations failed revalidation (traceId=${params.traceId})`,
        );
      }

      const recorded = await this.repo.recordAssistantQuery({
        userId: params.userId,
        channel,
        inputText: text,
        interpretation: gwRes.interpretation,
        status,
        candidates: {
          citations: citations.map((c) => ({
            documentPublicId: c.documentPublicId,
            code: c.code,
            version: c.version,
            section: c.section,
            page: c.page,
            knowledgeChunkPublicId: c.knowledgeChunkPublicId,
          })),
        },
        traceId: params.traceId,
        responseMs: Date.now() - startedAt,
      });

      return {
        queryPublicId: recorded.publicId,
        status,
        answer: hasAnswer ? (gwRes.answer ?? null) : null,
        message: hasAnswer ? null : t('errors.procedures.abstain'),
        citations: hasAnswer ? citations : [],
      };
    } catch (error) {
      this.logger.warn(
        `Procedure assistant failed: ${(error as Error).message}`,
      );
      const recorded = await this.repo.recordAssistantQuery({
        userId: params.userId,
        channel,
        inputText: text,
        status: 'ABSTAIN',
        candidates: { citations: [], fallback: true },
        traceId: params.traceId,
        responseMs: Date.now() - startedAt,
      });
      return {
        queryPublicId: recorded.publicId,
        status: 'FALLBACK',
        answer: null,
        message: t('errors.procedures.fallback'),
        citations: [],
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Publishes a new procedure version or replaces an existing one atomically (TH-02 RF-01..RF-03, RT-03).
   * Retires the previous current version and its KnowledgeChunks, writes `AuditLog` with `PUBLISH`,
   * and triggers `ProcedureIndexingGateway` AFTER commit (indexing failures never roll back publication).
   */
  async publishDocument(
    actor: AuditActor,
    input: PublishProcedureInput,
  ): Promise<ProcedureVersionRow> {
    const valid = validatePublishProcedureInput(input);
    let retiredPublicIds: string[] = [];

    const published = await this.repo
      .runInTransaction(async (tx) => {
        const currentForCode = await this.repo.lockCurrentByCode(
          valid.code,
          tx,
        );

        let replacedTarget = currentForCode;
        if (valid.replacesDocumentId !== undefined) {
          const explicit = await this.repo.findByIdForReplace(
            valid.replacesDocumentId,
            tx,
          );
          if (!explicit) {
            throw new GraphQLError(t('errors.procedures.notFound'), {
              extensions: { code: 'NOT_FOUND' },
            });
          }
          if (explicit.code !== valid.code) {
            throw validationError('code', 'INVALID');
          }
          if (explicit.version === valid.version) {
            throw validationError('version', 'INVALID');
          }
          replacedTarget = explicit;
        }

        if (await this.repo.versionExists(valid.code, valid.version, tx)) {
          throw new GraphQLError(t('errors.procedures.versionTaken'), {
            extensions: { code: 'CONFLICT', details: { field: 'version' } },
          });
        }

        let roleIds: bigint[] = [];
        if (valid.roleCodes !== undefined) {
          const resolved = await this.repo.resolveActiveRoleIds(
            valid.roleCodes,
            tx,
          );
          if (resolved.missing.length > 0) {
            throw new GraphQLError(t('errors.procedures.roleUnknown'), {
              extensions: {
                code: 'VAL-001',
                details: { field: 'roleCodes', reason: 'INVALID' },
              },
            });
          }
          roleIds = resolved.ids;
        } else if (replacedTarget) {
          roleIds = [...replacedTarget.roleIds];
        }

        const toRetire = new Map<bigint, string>();
        if (currentForCode)
          toRetire.set(currentForCode.id, currentForCode.publicId);
        if (replacedTarget && replacedTarget.isCurrent) {
          toRetire.set(replacedTarget.id, replacedTarget.publicId);
        }

        for (const id of toRetire.keys()) {
          await this.repo.retireDocument(id, tx);
        }
        retiredPublicIds = [...toRetire.values()];

        const created = await this.repo.createPublishedDocument(
          {
            code: valid.code,
            title: valid.title,
            docType: valid.docType,
            contentMarkdown: valid.contentMarkdown,
            version: valid.version,
            publishedBy: actor.userId,
            replacesDocumentId: replacedTarget?.id ?? null,
            roleIds,
          },
          tx,
        );

        await this.repo.recordAudit(
          actor,
          {
            action: 'PUBLISH',
            entityName: 'ProcedureDocument',
            entityPublicId: created.publicId,
            oldValues: replacedTarget
              ? {
                  id: replacedTarget.id,
                  publicId: replacedTarget.publicId,
                  code: replacedTarget.code,
                  version: replacedTarget.version,
                }
              : null,
            newValues: {
              id: created.id,
              publicId: created.publicId,
              code: created.code,
              version: created.version,
              roleCodes: created.roleCodes,
            },
          },
          tx,
        );

        return created;
      })
      .catch((error: unknown) => {
        if (isProcedureVersionConflict(error)) {
          throw conflictError(
            'version',
            t('errors.procedures.publishConflict'),
          );
        }
        throw error;
      });

    // Trigger indexing after commit: failures are logged and never roll back publication (RT-04 / RT-07).
    if (this.indexing) {
      for (const retiredPublicId of retiredPublicIds) {
        try {
          await this.indexing.retire(retiredPublicId);
        } catch (error) {
          this.logger.error(
            `Failed to retire procedure document index (publicId=${retiredPublicId}): ${(error as Error).message}`,
          );
        }
      }
      try {
        await this.indexing.index(published.publicId);
      } catch (error) {
        this.logger.error(
          `Failed to index published procedure document (publicId=${published.publicId}): ${(error as Error).message}`,
        );
      }
    }

    return published;
  }

  /** Lists all versions (current and historical) for a document code (TH-02 RF-02). */
  async history(code: string): Promise<ProcedureVersionRow[]> {
    const trimmed = (code ?? '').trim();
    if (!trimmed) throw validationError('code', 'REQUIRED');
    return this.repo.listHistoryByCode(trimmed);
  }

  /**
   * Records an immutable supervised practice evaluation (TH-02 RF-04 & RT-05), once per client
   * `publicId`. Rejects self-evaluation and retired documents, and writes `AuditLog` in the same transaction.
   */
  async recordPractice(
    actor: AuditActor,
    input: RecordPracticeInput,
  ): Promise<SupervisedPracticeRow> {
    const valid = validateRecordPracticeInput(input, actor.userId);

    return this.repo.runInTransaction((tx) =>
      idempotent(valid.publicId, {
        find: () => this.repo.findPracticeByPublicId(valid.publicId, tx),
        same: (existing) =>
          existing.traineeUserId === valid.traineeUserId &&
          existing.supervisorUserId === actor.userId &&
          existing.procedureDocumentId === valid.procedureDocumentId &&
          existing.result === valid.result &&
          (existing.notes ?? null) === valid.notes,
        create: async () => {
          const trainee = await this.repo.findActiveUser(
            valid.traineeUserId,
            tx,
          );
          if (!trainee) {
            throw new GraphQLError(t('errors.database.notFound'), {
              extensions: { code: 'NOT_FOUND' },
            });
          }
          const doc = await this.repo.findDocumentExists(
            valid.procedureDocumentId,
            tx,
          );
          if (!doc) {
            throw new GraphQLError(t('errors.procedures.notFound'), {
              extensions: { code: 'NOT_FOUND' },
            });
          }
          if (!doc.isCurrent) {
            throw new GraphQLError(t('errors.procedures.documentRetired'), {
              extensions: {
                code: 'VAL-001',
                details: { field: 'procedureDocumentId', reason: 'INVALID' },
              },
            });
          }

          const practice = await this.repo.createSupervisedPractice(
            {
              publicId: valid.publicId,
              traineeUserId: valid.traineeUserId,
              supervisorUserId: actor.userId,
              procedureDocumentId: valid.procedureDocumentId,
              result: valid.result,
              notes: valid.notes,
            },
            tx,
          );

          await this.repo.recordAudit(
            actor,
            {
              action: 'CREATE',
              entityName: 'SupervisedPractice',
              entityPublicId: practice.publicId,
              newValues: {
                traineeUserId: practice.traineeUserId,
                supervisorUserId: practice.supervisorUserId,
                procedureDocumentId: practice.procedureDocumentId,
                result: practice.result,
              },
            },
            tx,
          );

          return practice;
        },
      }),
    );
  }

  /**
   * Lists supervised practices (TH-02 RF-05).
   * Callers without `procedures.practice.read` can only see their own practices.
   */
  async listPractices(
    callerUserId: bigint,
    canReadAll: boolean,
    traineeUserId?: bigint | null,
    skip?: number | null,
    take?: number | null,
  ): Promise<SupervisedPracticeRow[]> {
    const page = procedurePage(skip, take);
    const effectiveTraineeId = canReadAll
      ? (traineeUserId ?? undefined)
      : callerUserId;
    return this.repo.listSupervisedPractices(effectiveTraineeId, page);
  }
}
