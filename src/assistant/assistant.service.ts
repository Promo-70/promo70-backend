import { Inject, Injectable, Logger } from '@nestjs/common';
import { I18nContext, t } from '@nestjs/i18n';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { validationError } from '../common/validation-error.js';
import type {
  AssistantQueryStatus,
  SalesChannel,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
import type { PublicProductSummary } from '../stock/stock.service.js';
import { StockService } from '../stock/stock.service.js';
import {
  ASSISTANT_GATEWAY,
  type AssistantGateway,
  type AssistantGatewayResponse,
} from './assistant.gateway.js';
import {
  ASSISTANT_REPOSITORY,
  type AssistantRepository,
} from './assistant.repository.js';
import {
  ASSISTANT_TIMEOUT_MS,
  assistantText,
  decide,
} from './assistant.rules.js';

export interface AskAssistant {
  text?: string | null;
  carId?: bigint | null;
  vehicleText?: string | null;
  channel?: SalesChannel | null;
}

export interface AssistantSource {
  title: string;
  version: string;
  page: number | null;
  section: string | null;
}

export interface AssistantCandidate {
  product: PublicProductSummary;
  confidence: number;
  /** Always true: a suggestion, not a confirmed compatibility */
  suggestion: true;
  sources: AssistantSource[];
}

export interface AssistantAnswer {
  queryId: string;
  status: AssistantQueryStatus;
  interpretation: unknown;
  clarification: string | null;
  message: string | null;
  lowConfidence: boolean;
  fallback: boolean;
  /** Operations to offer instead when fallback is true */
  fallbackOperations: string[];
  candidates: AssistantCandidate[];
}

/** Stored in AssistantQuery.candidates for each candidate shown. */
interface StoredCandidate {
  productId: string;
  productPublicId: string;
  confidence: number;
  chunks: Array<{
    knowledgeChunkPublicId: string;
    title: string;
    version: string;
    page: number | null;
    section: string | null;
  }>;
}

class AssistantTimeout extends Error {}

/**
 * Free-text questions to the assistant (SE-02). The gateway's candidates are checked against the active
 * catalog and the sources in force; every question is stored in AssistantQuery, and a suggestion becomes
 * a choice only when the customer confirms it. When the assistant is slow or down, the answer offers the
 * conventional search instead of an error.
 */
@Injectable()
export class AssistantService {
  private readonly logger = new Logger(AssistantService.name);

  constructor(
    @Inject(ASSISTANT_GATEWAY) private readonly gateway: AssistantGateway,
    @Inject(ASSISTANT_REPOSITORY) private readonly repo: AssistantRepository,
    private readonly stock: StockService,
    private readonly i18n: I18nContext,
  ) {}

  async ask(
    input: AskAssistant,
    userId: bigint | null,
    traceId: string,
  ): Promise<AssistantAnswer> {
    const text = assistantText(input.text);
    const vehicleText = input.vehicleText?.trim() || undefined;
    if (vehicleText && vehicleText.length > 250)
      throw validationError('vehicleText', 'INVALID');
    const channel = input.channel ?? 'WEB';
    const started = Date.now();

    let response: AssistantGatewayResponse | null = null;
    let reason: 'TIMEOUT' | 'UNAVAILABLE' | null = null;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new AssistantTimeout());
        }, ASSISTANT_TIMEOUT_MS);
      });
      response = await Promise.race([
        this.gateway.query({
          text,
          vehicle:
            input.carId != null || vehicleText
              ? { carId: input.carId?.toString(), text: vehicleText }
              : undefined,
          locale: this.i18n.locale,
          signal: controller.signal,
        }),
        timeout,
      ]);
    } catch (error) {
      reason = error instanceof AssistantTimeout ? 'TIMEOUT' : 'UNAVAILABLE';
      if (reason === 'UNAVAILABLE')
        this.logger.warn(
          `Assistant failed: ${error instanceof Error ? error.message : String(error)}`,
        );
    } finally {
      clearTimeout(timer);
    }

    if (!response) {
      const row = await this.repo.create({
        userId,
        channel,
        inputText: text,
        interpretation: { reason: reason! },
        status: 'ABSTAIN',
        candidates: [],
        traceId,
        responseMs: Date.now() - started,
      });
      return {
        queryId: row.publicId,
        status: 'ABSTAIN',
        interpretation: { reason },
        clarification: null,
        message: t('errors.assistant.fallback'),
        lowConfidence: false,
        fallback: true,
        fallbackOperations: ['searchByCode', 'searchByVehicle'],
        candidates: [],
      };
    }

    const checked = await this.checkCandidates(response);
    const decision = decide(response.status, checked);
    const summaries = await this.stock.summaries(
      decision.candidates.map((c) => BigInt(c.stored.productId)),
    );
    const candidates = decision.candidates.filter((c) =>
      summaries.has(BigInt(c.stored.productId)),
    );
    const row = await this.repo.create({
      userId,
      channel,
      inputText: text,
      interpretation: (response.interpretation ?? {}) as object,
      status: decision.status,
      candidates: candidates.map((c) => ({ ...c.stored })),
      traceId,
      responseMs: Date.now() - started,
    });
    return {
      queryId: row.publicId,
      status: decision.status,
      interpretation: response.interpretation ?? null,
      clarification:
        decision.status === 'CLARIFY' ? (response.clarification ?? null) : null,
      message:
        decision.status === 'ABSTAIN'
          ? t('errors.assistant.abstain')
          : decision.lowConfidence
            ? t('errors.assistant.lowConfidence')
            : null,
      lowConfidence: decision.lowConfidence,
      fallback: false,
      fallbackOperations: [],
      candidates: candidates.map((c) => ({
        product: summaries.get(BigInt(c.stored.productId))!,
        confidence: c.confidence,
        suggestion: true,
        sources: c.stored.chunks.map(({ title, version, page, section }) => ({
          title,
          version,
          page,
          section,
        })),
      })),
    };
  }

  /**
   * The customer's explicit choice of a candidate. Only a candidate of that query, only by its owner
   * (a visitor's query: whoever has its publicId). Choosing the same part again is fine.
   */
  async confirm(
    queryPublicId: string,
    productPublicId: string,
    userId: bigint | null,
  ) {
    const query = await this.repo
      .findByPublicId(queryPublicId)
      .catch(() => null);
    if (!query || (query.userId != null && query.userId !== userId))
      throw notFoundError();
    const stored = (
      (query.candidates ?? []) as unknown as StoredCandidate[]
    ).find((c) => c.productPublicId === productPublicId);
    if (!stored) throw validationError('productId', 'INVALID');
    const productId = BigInt(stored.productId);
    const updated = await this.repo.choose(query.id, productId);
    if (updated.chosenProductId !== productId)
      throw conflictError('productId', t('errors.assistant.alreadyChosen'));
    return {
      queryId: query.publicId,
      productId: productPublicId,
      confirmed: true,
    };
  }

  /** Stored questions for staff review, newest first. */
  list(skip?: number | null, take?: number | null) {
    const p = page(skip, take);
    return this.repo.list(p.skip, p.take);
  }

  /** Keeps candidates of active products that cite at least one chunk of a source in force. */
  private async checkCandidates(response: AssistantGatewayResponse) {
    const raw = response.status === 'ANSWER' ? (response.candidates ?? []) : [];
    if (!raw.length) return [];
    const products = new Map(
      (
        await this.repo.findActiveProducts([
          ...new Set(raw.map((c) => c.productPublicId)),
        ])
      ).map((p) => [p.publicId, p.id]),
    );
    const chunks = new Map(
      (
        await this.repo.findValidChunks([
          ...new Set(
            raw.flatMap((c) =>
              (c.chunks ?? []).map((k) => k.knowledgeChunkPublicId),
            ),
          ),
        ])
      ).map((k) => [k.publicId, k]),
    );
    const result: Array<{ confidence: number; stored: StoredCandidate }> = [];
    const seen = new Set<string>();
    for (const candidate of raw) {
      const productId = products.get(candidate.productPublicId);
      if (productId == null || seen.has(candidate.productPublicId)) continue;
      const cited = (candidate.chunks ?? []).flatMap((k) => {
        const chunk = chunks.get(k.knowledgeChunkPublicId);
        return chunk
          ? [
              {
                knowledgeChunkPublicId: chunk.publicId,
                title: chunk.title,
                version: chunk.version,
                page: chunk.page,
                section: chunk.section,
              },
            ]
          : [];
      });
      if (!cited.length) continue;
      seen.add(candidate.productPublicId);
      result.push({
        confidence: candidate.confidence,
        stored: {
          productId: productId.toString(),
          productPublicId: candidate.productPublicId,
          confidence: candidate.confidence,
          chunks: cited,
        },
      });
    }
    return result;
  }
}
