import { Injectable, Logger } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import '../i18n/translations.js';
import type { SearchHit } from './technical-source.rules.js';

export const SOURCE_INGESTION_GATEWAY = Symbol('SOURCE_INGESTION_GATEWAY');

/**
 * Indexing of technical sources (SE-04 RT-03), built by the AI team. The backend computes no embeddings.
 *
 * Pending confirmation with the AI lead: embedding model and version, whether indexing is synchronous
 * or queued, and how an unreadable document is reported.
 */
export interface SourceIngestionGateway {
  /** Model name and version written to ControlQueryRun.embedding_model. */
  readonly embeddingModel: string;
  /** Turns the stored document into KnowledgeChunk rows (about 400 tokens, 768-dimension embedding, page, section). */
  ingest(source: { id: bigint; fileKey: string }): Promise<void>;
  /** Results for `question` restricted to the source, best first, to grade a control query. */
  search(question: string, sourceId: bigint): Promise<SearchHit[]>;
}

/**
 * Stand-in until the AI team plugs in the real gateway: nothing is indexed, and control queries
 * cannot run (SERVICE_UNAVAILABLE), so no source can be published without real search results.
 */
@Injectable()
export class PendingSourceIngestionGateway implements SourceIngestionGateway {
  private readonly logger = new Logger(PendingSourceIngestionGateway.name);
  readonly embeddingModel = 'none';

  ingest(source: { id: bigint }): Promise<void> {
    this.logger.warn(
      `Technical source ${source.id} stored but not indexed: no indexing gateway is configured`,
    );
    return Promise.resolve();
  }

  search(): Promise<SearchHit[]> {
    return Promise.reject(
      new GraphQLError(t('errors.technicalSource.indexingUnavailable'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
      }),
    );
  }
}
