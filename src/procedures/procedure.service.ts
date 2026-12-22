import { Inject, Injectable, Logger } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  ASSISTANT_GATEWAY,
  type AssistantGateway,
} from '../assistant/assistant.gateway.js';
import type { SalesChannel } from '../generated/prisma/enums.js';
import '../i18n/translations.js';
import {
  PROCEDURE_REPOSITORY,
  type ProcedureDocumentDetailRow,
  type ProcedureDocumentSummaryRow,
  type ProcedureRepository,
} from './procedure.repository.js';
import {
  filterAuthorizedCitations,
  procedurePage,
  validateAskProcedureText,
  validateProcedureFilter,
  type CitedChunkInput,
  type ProcedureFilterInput,
} from './procedure.rules.js';
import type { ProcedureAssistantAnswer } from './procedure.types.js';

const GATEWAY_TIMEOUT_MS = 10_000;

@Injectable()
export class ProcedureService {
  private readonly logger = new Logger(ProcedureService.name);

  constructor(
    @Inject(PROCEDURE_REPOSITORY) private readonly repo: ProcedureRepository,
    @Inject(ASSISTANT_GATEWAY) private readonly gateway: AssistantGateway,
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

    const allowedDocs = await this.repo.findAccessibleDocumentRefs(params.userId, params.canManage);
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
      const gwRes = await this.gateway.query({
        text,
        locale: params.locale,
        allowedProcedureDocumentIds: allowedDocs.map((d) => d.publicId),
        signal: controller.signal,
      });

      const rawCitations: CitedChunkInput[] = [
        ...(gwRes.citations ?? []),
        ...gwRes.candidates.flatMap((c) => c.chunks),
      ];

      const chunkPublicIds = [...new Set(rawCitations.map((c) => c.knowledgeChunkPublicId))];
      const authorizedChunks = await this.repo.findActiveChunksByPublicIds(
        chunkPublicIds,
        allowedDocs.map((d) => d.id),
      );
      const authorizedMap = new Map(
        authorizedChunks.map((chunk) => [chunk.knowledgeChunkPublicId, chunk]),
      );
      const citations = filterAuthorizedCitations(rawCitations, authorizedMap);

      const hasAnswer = gwRes.status === 'ANSWER' && citations.length > 0;
      const status = hasAnswer ? 'ANSWER' : 'ABSTAIN';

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
      this.logger.warn(`Procedure assistant failed: ${(error as Error).message}`);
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
}
