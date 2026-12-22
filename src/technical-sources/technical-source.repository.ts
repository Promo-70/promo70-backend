import type { Tx } from '../common/transaction.js';
import type {
  ControlQueryRun,
  TechnicalSource,
} from '../generated/prisma/client.js';
import type { SourceType } from './technical-source.rules.js';

export const TECHNICAL_SOURCE_REPOSITORY = Symbol(
  'TECHNICAL_SOURCE_REPOSITORY',
);

export interface TechnicalSourceFilter {
  isActive?: boolean | null;
  sourceType?: string | null;
  /** Part of the title, any case */
  title?: string | null;
}

export interface NewTechnicalSource {
  title: string;
  sourceType: SourceType;
  version: string;
  fileUrl: string;
  replacesSourceId: bigint | null;
  uploadedBy: bigint;
}

export interface ControlQueryRow {
  id: bigint;
  question: string;
  expectedReference: string | null;
  expectedProductId: bigint | null;
}

export interface NewControlQueryRun {
  controlQueryId: bigint;
  technicalSourceId: bigint;
  runBatchId: string;
  embeddingModel: string;
  hitRank: number | null;
  passed: boolean;
}

/** Data TechnicalSourceService needs. The Prisma implementation is in prisma-technical-source.repository.ts. */
export interface TechnicalSourceRepository {
  findById(id: bigint, tx?: Tx): Promise<TechnicalSource | null>;
  findByTitleVersion(
    title: string,
    version: string,
  ): Promise<TechnicalSource | null>;
  /** The source that already replaces `id`, if any (replaces_source_id is unique). */
  findReplacementOf(id: bigint): Promise<TechnicalSource | null>;
  list(
    filter: TechnicalSourceFilter,
    skip: number,
    take: number,
  ): Promise<TechnicalSource[]>;
  count(filter: TechnicalSourceFilter): Promise<number>;
  create(tx: Tx, data: NewTechnicalSource): Promise<TechnicalSource>;
  /** Copies the control queries of `fromId` to `toId`; returns how many. */
  copyControlQueries(
    tx: Tx,
    fromId: bigint,
    toId: bigint,
    createdBy: bigint,
  ): Promise<number>;
  controlQueries(sourceId: bigint): Promise<ControlQueryRow[]>;
  insertRuns(tx: Tx, runs: NewControlQueryRun[]): Promise<ControlQueryRun[]>;
  /** Every run of the source, newest first. */
  runs(sourceId: bigint): Promise<ControlQueryRun[]>;
  /** The rows of the newest run batch of the source (empty when it has none). */
  latestRun(tx: Tx, sourceId: bigint): Promise<ControlQueryRun[]>;
  /** Locks the source row until the transaction ends. */
  lock(tx: Tx, id: bigint): Promise<void>;
  /** Marks an inactive, unretired source published; null when it no longer qualifies. */
  publish(
    tx: Tx,
    id: bigint,
    publishedBy: bigint,
    at: Date,
  ): Promise<TechnicalSource | null>;
  /** Retires a source (published or not), so it can no longer be published; null when already retired. */
  retire(tx: Tx, id: bigint, at: Date): Promise<TechnicalSource | null>;
  /** Takes the source's KnowledgeChunk rows out of search; returns how many. */
  deactivateChunks(tx: Tx, sourceId: bigint): Promise<number>;
}
