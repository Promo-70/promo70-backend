import { Injectable } from '@nestjs/common';
import { lockRow } from '../common/audit.js';
import type { Tx } from '../common/transaction.js';
import type {
  ControlQueryRun,
  Prisma,
  TechnicalSource,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  ControlQueryRow,
  NewControlQueryRun,
  NewTechnicalSource,
  TechnicalSourceFilter,
  TechnicalSourceRepository,
} from './technical-source.repository.js';

@Injectable()
export class PrismaTechnicalSourceRepository implements TechnicalSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: bigint, tx?: Tx): Promise<TechnicalSource | null> {
    return (tx ?? this.prisma).technicalSource.findUnique({ where: { id } });
  }

  findByTitleVersion(
    title: string,
    version: string,
  ): Promise<TechnicalSource | null> {
    return this.prisma.technicalSource.findUnique({
      where: { title_version: { title, version } },
    });
  }

  findReplacementOf(id: bigint): Promise<TechnicalSource | null> {
    return this.prisma.technicalSource.findUnique({
      where: { replacesSourceId: id },
    });
  }

  list(
    filter: TechnicalSourceFilter,
    skip: number,
    take: number,
  ): Promise<TechnicalSource[]> {
    return this.prisma.technicalSource.findMany({
      where: where(filter),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  count(filter: TechnicalSourceFilter): Promise<number> {
    return this.prisma.technicalSource.count({ where: where(filter) });
  }

  create(tx: Tx, data: NewTechnicalSource): Promise<TechnicalSource> {
    return tx.technicalSource.create({ data });
  }

  async copyControlQueries(
    tx: Tx,
    fromId: bigint,
    toId: bigint,
    createdBy: bigint,
  ): Promise<number> {
    const queries = await tx.controlQuery.findMany({
      where: { technicalSourceId: fromId },
      orderBy: { id: 'asc' },
      select: {
        question: true,
        expectedProductId: true,
        expectedReference: true,
        categoryId: true,
      },
    });
    if (queries.length === 0) return 0;
    const { count } = await tx.controlQuery.createMany({
      data: queries.map((q) => ({ ...q, technicalSourceId: toId, createdBy })),
    });
    return count;
  }

  controlQueries(sourceId: bigint): Promise<ControlQueryRow[]> {
    return this.prisma.controlQuery.findMany({
      where: { technicalSourceId: sourceId },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        question: true,
        expectedReference: true,
        expectedProductId: true,
      },
    });
  }

  insertRuns(tx: Tx, runs: NewControlQueryRun[]): Promise<ControlQueryRun[]> {
    return tx.controlQueryRun.createManyAndReturn({ data: runs });
  }

  runs(sourceId: bigint): Promise<ControlQueryRun[]> {
    return this.prisma.controlQueryRun.findMany({
      where: { technicalSourceId: sourceId },
      orderBy: [{ executedAt: 'desc' }, { id: 'desc' }],
    });
  }

  async latestRun(tx: Tx, sourceId: bigint): Promise<ControlQueryRun[]> {
    // Rows of one batch are inserted together; the newest row names the newest batch.
    const newest = await tx.controlQueryRun.findFirst({
      where: { technicalSourceId: sourceId },
      orderBy: [{ executedAt: 'desc' }, { id: 'desc' }],
      select: { runBatchId: true },
    });
    if (!newest) return [];
    return tx.controlQueryRun.findMany({
      where: { technicalSourceId: sourceId, runBatchId: newest.runBatchId },
      orderBy: { id: 'asc' },
    });
  }

  lock(tx: Tx, id: bigint): Promise<void> {
    return lockRow(tx, 'TechnicalSource', id);
  }

  async publish(
    tx: Tx,
    id: bigint,
    publishedBy: bigint,
    at: Date,
  ): Promise<TechnicalSource | null> {
    const { count } = await tx.technicalSource.updateMany({
      where: { id, isActive: false, retiredAt: null },
      data: {
        publishedBy,
        publishedAt: at,
        controlQueriesPassed: true,
        isActive: true,
        updatedAt: at,
      },
    });
    return count === 1
      ? tx.technicalSource.findUniqueOrThrow({ where: { id } })
      : null;
  }

  async retire(tx: Tx, id: bigint, at: Date): Promise<TechnicalSource | null> {
    const { count } = await tx.technicalSource.updateMany({
      where: { id, retiredAt: null },
      data: { isActive: false, retiredAt: at, updatedAt: at },
    });
    return count === 1
      ? tx.technicalSource.findUniqueOrThrow({ where: { id } })
      : null;
  }

  async deactivateChunks(tx: Tx, sourceId: bigint): Promise<number> {
    const { count } = await tx.knowledgeChunk.updateMany({
      where: { technicalSourceId: sourceId, isActive: true },
      data: { isActive: false, updatedAt: new Date() },
    });
    return count;
  }
}

function where(
  filter: TechnicalSourceFilter,
): Prisma.TechnicalSourceWhereInput {
  return {
    ...(filter.isActive != null ? { isActive: filter.isActive } : {}),
    ...(filter.sourceType ? { sourceType: filter.sourceType } : {}),
    ...(filter.title?.trim()
      ? { title: { contains: filter.title.trim(), mode: 'insensitive' } }
      : {}),
  };
}
