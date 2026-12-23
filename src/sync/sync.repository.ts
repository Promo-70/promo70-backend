import type {
  Prisma,
  SyncOperationStatus,
  SyncQueueLog,
} from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';

export const SYNC_REPOSITORY = Symbol('SYNC_REPOSITORY');

export interface NewSyncQueueLog {
  publicId: string;
  userId: bigint;
  deviceId: string;
  operationType: string;
  payload: Prisma.InputJsonValue;
  status: SyncOperationStatus;
  conflictReason?: string | null;
  createdOfflineAt: Date;
  syncedAt: Date;
}

export interface UpdateSyncQueueLog {
  status: SyncOperationStatus;
  conflictReason?: string | null;
  payload?: Prisma.InputJsonValue;
  reviewedBy?: bigint | null;
  resolvedAt?: Date | null;
}

export interface SyncListFilter {
  status?: SyncOperationStatus | null;
  userId?: bigint | null;
  deviceId?: string | null;
}

export interface SyncRepository {
  findByPublicId(publicId: string, tx?: Tx): Promise<SyncQueueLog | null>;
  /**
   * Reads the row and locks it until `tx` ends, so two reviewers resolving the same operation run
   * one after the other and the second sees the first one's status.
   */
  findForUpdate(publicId: string, tx: Tx): Promise<SyncQueueLog | null>;
  create(data: NewSyncQueueLog, tx?: Tx): Promise<SyncQueueLog>;
  update(id: bigint, data: UpdateSyncQueueLog, tx?: Tx): Promise<SyncQueueLog>;
  list(
    filter: SyncListFilter,
    skip: number,
    take: number,
  ): Promise<SyncQueueLog[]>;
}
