import type { Prisma, SyncQueueLog } from '../../generated/prisma/client.js';
import type {
  NewSyncQueueLog,
  SyncListFilter,
  SyncRepository,
  UpdateSyncQueueLog,
} from '../sync.repository.js';

/** In-memory SyncRepository for unit tests (mirrors src/stock/testing pattern). */
export class FakeSyncRepository implements SyncRepository {
  private seq = 1n;
  readonly rows = new Map<string, SyncQueueLog>();

  async findByPublicId(publicId: string): Promise<SyncQueueLog | null> {
    return this.rows.get(publicId) ?? null;
  }

  /** No locks in memory: the fake transaction runs one operation at a time. */
  findForUpdate(publicId: string): Promise<SyncQueueLog | null> {
    return this.findByPublicId(publicId);
  }

  /** Copy of the rows, restored by the fake transaction when it rolls back. */
  snapshot(): Map<string, SyncQueueLog> {
    return new Map(this.rows);
  }

  restore(saved: Map<string, SyncQueueLog>): void {
    this.rows.clear();
    for (const [key, row] of saved) this.rows.set(key, row);
  }

  async create(data: NewSyncQueueLog): Promise<SyncQueueLog> {
    if (this.rows.has(data.publicId)) {
      const err = new Error(`Duplicate publicId ${data.publicId}`) as Error & {
        code?: string;
        meta?: Record<string, unknown>;
      };
      err.code = 'P2002';
      err.meta = { target: ['public_id'] };
      throw err;
    }
    const now = new Date();
    const row: SyncQueueLog = {
      id: this.seq++,
      publicId: data.publicId,
      userId: data.userId,
      deviceId: data.deviceId,
      operationType: data.operationType,
      payload: data.payload as Prisma.JsonValue,
      status: data.status,
      conflictReason: data.conflictReason ?? null,
      reviewedBy: null,
      createdOfflineAt: data.createdOfflineAt,
      syncedAt: data.syncedAt,
      resolvedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.set(row.publicId, row);
    return row;
  }

  async update(id: bigint, data: UpdateSyncQueueLog): Promise<SyncQueueLog> {
    for (const [key, row] of this.rows) {
      if (row.id === id) {
        const updated: SyncQueueLog = {
          ...row,
          status: data.status,
          conflictReason:
            data.conflictReason !== undefined
              ? data.conflictReason
              : row.conflictReason,
          payload:
            data.payload !== undefined
              ? (data.payload as Prisma.JsonValue)
              : row.payload,
          reviewedBy:
            data.reviewedBy !== undefined ? data.reviewedBy : row.reviewedBy,
          resolvedAt:
            data.resolvedAt !== undefined ? data.resolvedAt : row.resolvedAt,
          updatedAt: new Date(),
        };
        this.rows.set(key, updated);
        return updated;
      }
    }
    throw new Error(`SyncQueueLog ${id} not found`);
  }

  async list(
    filter: SyncListFilter,
    skip: number,
    take: number,
  ): Promise<SyncQueueLog[]> {
    const items = [...this.rows.values()]
      .filter((r) => !filter.status || r.status === filter.status)
      .filter((r) =>
        filter.userId === undefined || filter.userId === null
          ? true
          : r.userId === filter.userId,
      )
      .filter((r) => !filter.deviceId || r.deviceId === filter.deviceId)
      .sort((a, b) => b.syncedAt.getTime() - a.syncedAt.getTime());
    return items.slice(skip, skip + take);
  }
}
