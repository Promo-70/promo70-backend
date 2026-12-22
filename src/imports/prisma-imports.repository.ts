import { Injectable } from '@nestjs/common';
import type { Tx } from '../common/transaction.js';
import { Prisma, type ImportBatch } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  ImportBatchFilter,
  ImportsRepository,
  NewImportBatch,
  ValidationOutcome,
} from './imports.repository.js';
import type { ImportSummary } from './imports.rules.js';

@Injectable()
export class PrismaImportsRepository implements ImportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: NewImportBatch): Promise<ImportBatch> {
    return this.prisma.importBatch.create({
      data: { ...data, status: 'VALIDATING' },
    });
  }

  findById(id: bigint, tx?: Tx): Promise<ImportBatch | null> {
    return (tx ?? this.prisma).importBatch.findUnique({ where: { id } });
  }

  list(
    filter: ImportBatchFilter,
    skip: number,
    take: number,
  ): Promise<ImportBatch[]> {
    return this.prisma.importBatch.findMany({
      where: where(filter),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  count(filter: ImportBatchFilter): Promise<number> {
    return this.prisma.importBatch.count({ where: where(filter) });
  }

  findImportedByHash(fileHash: string, tx?: Tx): Promise<ImportBatch | null> {
    return (tx ?? this.prisma).importBatch.findFirst({
      where: { fileHash, status: 'IMPORTED' },
    });
  }

  saveValidation(id: bigint, outcome: ValidationOutcome): Promise<ImportBatch> {
    return this.prisma.importBatch.update({
      where: { id },
      data: {
        status: outcome.status,
        totalRows: outcome.totalRows,
        errorRows: outcome.errorRows,
        errorReport: outcome.errorReport
          ? (outcome.errorReport as unknown as Prisma.InputJsonArray)
          : Prisma.DbNull,
        summary: outcome.summary
          ? (outcome.summary as Prisma.InputJsonObject)
          : Prisma.DbNull,
        updatedAt: new Date(),
      },
    });
  }

  async lock(tx: Tx, id: bigint): Promise<void> {
    await tx.$queryRaw`SELECT 1 FROM "ImportBatch" WHERE id = ${id} FOR UPDATE`;
  }

  async approve(
    tx: Tx,
    id: bigint,
    approvedBy: bigint,
  ): Promise<ImportBatch | null> {
    const { count } = await tx.importBatch.updateMany({
      where: { id, status: 'READY' },
      data: { status: 'APPROVED', approvedBy, updatedAt: new Date() },
    });
    return count === 1
      ? tx.importBatch.findUniqueOrThrow({ where: { id } })
      : null;
  }

  markImported(
    tx: Tx,
    id: bigint,
    summary: ImportSummary,
    at: Date,
  ): Promise<ImportBatch> {
    return tx.importBatch.update({
      where: { id },
      data: {
        status: 'IMPORTED',
        importedAt: at,
        summary: summary as Prisma.InputJsonObject,
        updatedAt: at,
      },
    });
  }

  async reject(tx: Tx, id: bigint): Promise<ImportBatch | null> {
    const { count } = await tx.importBatch.updateMany({
      where: { id, status: 'READY' },
      data: { status: 'REJECTED', updatedAt: new Date() },
    });
    return count === 1
      ? tx.importBatch.findUniqueOrThrow({ where: { id } })
      : null;
  }
}

function where(filter: ImportBatchFilter): Prisma.ImportBatchWhereInput {
  return {
    ...(filter.importType ? { importType: filter.importType } : {}),
    ...(filter.status ? { status: filter.status } : {}),
  };
}
