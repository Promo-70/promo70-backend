import { randomUUID } from 'node:crypto';
import type { Tx } from '../../common/transaction.js';
import type {
  ControlQueryRun,
  TechnicalSource,
} from '../../generated/prisma/client.js';
import type {
  ControlQueryRow,
  NewControlQueryRun,
  NewTechnicalSource,
  TechnicalSourceFilter,
  TechnicalSourceRepository,
} from '../technical-source.repository.js';

interface FakeChunk {
  technicalSourceId: bigint;
  isActive: boolean;
}

interface FakeControlQuery extends ControlQueryRow {
  technicalSourceId: bigint;
  createdBy: bigint;
}

interface State {
  sources: TechnicalSource[];
  queries: FakeControlQuery[];
  runs: ControlQueryRun[];
  chunks: FakeChunk[];
}

/**
 * In-memory TechnicalSourceRepository for unit tests. `snapshot()` and `restore()` let a fake
 * TransactionService roll back what a failed transaction wrote.
 */
export class FakeTechnicalSourceRepository implements TechnicalSourceRepository {
  private state: State = { sources: [], queries: [], runs: [], chunks: [] };
  private nextId = 1n;
  private clock = 0;

  get sources(): readonly TechnicalSource[] {
    return this.state.sources;
  }

  get chunks(): readonly FakeChunk[] {
    return this.state.chunks;
  }

  get allRuns(): readonly ControlQueryRun[] {
    return this.state.runs;
  }

  snapshot(): State {
    return structuredClone(this.state);
  }

  restore(state: State): void {
    this.state = state;
  }

  /** Test setup: a source row as the database would hold it. */
  seedSource(values: Partial<TechnicalSource> = {}): TechnicalSource {
    const id = values.id ?? this.nextId++;
    const now = new Date();
    const row: TechnicalSource = {
      id,
      publicId: randomUUID(),
      title: `Fuente ${id}`,
      sourceType: 'OEM_MANUAL',
      version: '1',
      fileUrl: `technical-sources/${id}.pdf`,
      replacesSourceId: null,
      controlQueriesPassed: false,
      publishedBy: null,
      publishedAt: null,
      retiredAt: null,
      isActive: false,
      uploadedBy: 1n,
      createdAt: now,
      updatedAt: now,
      ...values,
    };
    this.state.sources.push(row);
    return row;
  }

  seedQueries(sourceId: bigint, count: number, createdBy = 1n): void {
    for (let i = 0; i < count; i++) {
      this.state.queries.push({
        id: this.nextId++,
        technicalSourceId: sourceId,
        question: `Pregunta ${i + 1}`,
        expectedReference: `REF-${i + 1}`,
        expectedProductId: null,
        createdBy,
      });
    }
  }

  seedChunks(sourceId: bigint, count: number): void {
    for (let i = 0; i < count; i++)
      this.state.chunks.push({ technicalSourceId: sourceId, isActive: true });
  }

  findById(id: bigint): Promise<TechnicalSource | null> {
    return Promise.resolve(this.state.sources.find((s) => s.id === id) ?? null);
  }

  findByTitleVersion(
    title: string,
    version: string,
  ): Promise<TechnicalSource | null> {
    return Promise.resolve(
      this.state.sources.find(
        (s) => s.title === title && s.version === version,
      ) ?? null,
    );
  }

  findReplacementOf(id: bigint): Promise<TechnicalSource | null> {
    return Promise.resolve(
      this.state.sources.find((s) => s.replacesSourceId === id) ?? null,
    );
  }

  list(
    filter: TechnicalSourceFilter,
    skip: number,
    take: number,
  ): Promise<TechnicalSource[]> {
    return Promise.resolve(this.filtered(filter).slice(skip, skip + take));
  }

  count(filter: TechnicalSourceFilter): Promise<number> {
    return Promise.resolve(this.filtered(filter).length);
  }

  create(_tx: Tx, data: NewTechnicalSource): Promise<TechnicalSource> {
    if (
      this.state.sources.some(
        (s) => s.title === data.title && s.version === data.version,
      )
    )
      return Promise.reject(uniqueViolation('fuente_version_unica'));
    if (
      data.replacesSourceId != null &&
      this.state.sources.some(
        (s) => s.replacesSourceId === data.replacesSourceId,
      )
    )
      return Promise.reject(uniqueViolation('replaces_source_id'));
    return Promise.resolve(this.seedSource({ ...data }));
  }

  copyControlQueries(
    _tx: Tx,
    fromId: bigint,
    toId: bigint,
    createdBy: bigint,
  ): Promise<number> {
    const copies = this.state.queries
      .filter((q) => q.technicalSourceId === fromId)
      .map((q) => ({
        ...q,
        id: this.nextId++,
        technicalSourceId: toId,
        createdBy,
      }));
    this.state.queries.push(...copies);
    return Promise.resolve(copies.length);
  }

  controlQueries(sourceId: bigint): Promise<ControlQueryRow[]> {
    return Promise.resolve(
      this.state.queries
        .filter((q) => q.technicalSourceId === sourceId)
        .map(({ id, question, expectedReference, expectedProductId }) => ({
          id,
          question,
          expectedReference,
          expectedProductId,
        })),
    );
  }

  insertRuns(_tx: Tx, runs: NewControlQueryRun[]): Promise<ControlQueryRun[]> {
    const executedAt = new Date(Date.UTC(2026, 0, 1) + this.clock++ * 1000);
    const rows = runs.map((r) => ({
      ...r,
      id: this.nextId++,
      publicId: randomUUID(),
      executedAt,
    }));
    this.state.runs.push(...rows);
    return Promise.resolve(rows);
  }

  runs(sourceId: bigint): Promise<ControlQueryRun[]> {
    return Promise.resolve(
      this.state.runs
        .filter((r) => r.technicalSourceId === sourceId)
        .sort(
          (a, b) =>
            b.executedAt.getTime() - a.executedAt.getTime() ||
            Number(b.id - a.id),
        ),
    );
  }

  async latestRun(_tx: Tx, sourceId: bigint): Promise<ControlQueryRun[]> {
    const [newest] = await this.runs(sourceId);
    if (!newest) return [];
    return this.state.runs.filter(
      (r) =>
        r.technicalSourceId === sourceId && r.runBatchId === newest.runBatchId,
    );
  }

  lock(): Promise<void> {
    return Promise.resolve();
  }

  publish(
    _tx: Tx,
    id: bigint,
    publishedBy: bigint,
    at: Date,
  ): Promise<TechnicalSource | null> {
    const row = this.state.sources.find(
      (s) => s.id === id && !s.isActive && !s.retiredAt,
    );
    if (!row) return Promise.resolve(null);
    Object.assign(row, {
      publishedBy,
      publishedAt: at,
      controlQueriesPassed: true,
      isActive: true,
      updatedAt: at,
    });
    return Promise.resolve({ ...row });
  }

  retire(_tx: Tx, id: bigint, at: Date): Promise<TechnicalSource | null> {
    const row = this.state.sources.find((s) => s.id === id && !s.retiredAt);
    if (!row) return Promise.resolve(null);
    Object.assign(row, { isActive: false, retiredAt: at, updatedAt: at });
    return Promise.resolve({ ...row });
  }

  deactivateChunks(_tx: Tx, sourceId: bigint): Promise<number> {
    const active = this.state.chunks.filter(
      (c) => c.technicalSourceId === sourceId && c.isActive,
    );
    for (const chunk of active) chunk.isActive = false;
    return Promise.resolve(active.length);
  }

  private filtered(filter: TechnicalSourceFilter): TechnicalSource[] {
    const title = filter.title?.trim().toLowerCase();
    return this.state.sources.filter(
      (s) =>
        (filter.isActive == null || s.isActive === filter.isActive) &&
        (!filter.sourceType || s.sourceType === filter.sourceType) &&
        (!title || s.title.toLowerCase().includes(title)),
    );
  }
}

/** The shape of a Prisma P2002 error, enough for the service to recognise it. */
function uniqueViolation(target: string): Error {
  return Object.assign(new Error('Unique constraint failed'), {
    code: 'P2002',
    meta: { target },
  });
}
