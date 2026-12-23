import { Injectable } from '@nestjs/common';
import type { SyncQueueLog } from '../generated/prisma/client.js';
import { lockRow } from '../common/audit.js';
import { db } from '../common/errors.js';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  NewSyncQueueLog,
  SyncListFilter,
  SyncRepository,
  UpdateSyncQueueLog,
} from './sync.repository.js';

@Injectable()
export class PrismaSyncRepository implements SyncRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByPublicId(publicId: string, tx?: Tx): Promise<SyncQueueLog | null> {
    const client = tx ?? this.prisma;
    return client.syncQueueLog.findUnique({ where: { publicId } });
  }

  async findForUpdate(publicId: string, tx: Tx): Promise<SyncQueueLog | null> {
    const found = await tx.syncQueueLog.findUnique({
      where: { publicId },
      select: { id: true },
    });
    if (!found) return null;
    await lockRow(tx, 'SyncQueueLog', found.id);
    // Read again after the lock: a concurrent resolve may have committed meanwhile.
    return tx.syncQueueLog.findUnique({ where: { id: found.id } });
  }

  create(data: NewSyncQueueLog, tx?: Tx): Promise<SyncQueueLog> {
    const client = tx ?? this.prisma;
    return client.syncQueueLog.create({
      data: {
        publicId: data.publicId,
        userId: data.userId,
        deviceId: data.deviceId,
        operationType: data.operationType,
        payload: data.payload,
        status: data.status,
        conflictReason: data.conflictReason ?? null,
        createdOfflineAt: data.createdOfflineAt,
        syncedAt: data.syncedAt,
      },
    });
  }

  update(id: bigint, data: UpdateSyncQueueLog, tx?: Tx): Promise<SyncQueueLog> {
    const client = tx ?? this.prisma;
    return db(() =>
      client.syncQueueLog.update({
        where: { id },
        data: {
          status: data.status,
          ...(data.conflictReason !== undefined
            ? { conflictReason: data.conflictReason }
            : {}),
          ...(data.payload !== undefined ? { payload: data.payload } : {}),
          ...(data.reviewedBy !== undefined
            ? { reviewedBy: data.reviewedBy }
            : {}),
          ...(data.resolvedAt !== undefined
            ? { resolvedAt: data.resolvedAt }
            : {}),
          updatedAt: new Date(),
        },
      }),
    );
  }

  list(
    filter: SyncListFilter,
    skip: number,
    take: number,
  ): Promise<SyncQueueLog[]> {
    return this.prisma.syncQueueLog.findMany({
      where: {
        ...(filter.status ? { status: filter.status } : {}),
        ...(filter.userId !== undefined && filter.userId !== null
          ? { userId: filter.userId }
          : {}),
        ...(filter.deviceId ? { deviceId: filter.deviceId } : {}),
      },
      orderBy: [{ syncedAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }
}
