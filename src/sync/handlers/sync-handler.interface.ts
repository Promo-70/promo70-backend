import type { AuditActor } from '../../common/audit.js';
import type { Tx } from '../../common/transaction.js';
import type { SyncOperationType } from '../sync.types.js';

export const SYNC_HANDLERS = Symbol('SYNC_HANDLERS');

export interface SyncOperationContext {
  publicId: string;
  operationType: SyncOperationType;
  payload: unknown;
  createdOfflineAt: Date;
  deviceId: string;
  actor: AuditActor;
}

export interface SyncHandler {
  readonly type: SyncOperationType;
  /** Validates payload shape; throws validationError (VAL-001) if malformed. */
  validatePayload(payload: unknown): void;
  /**
   * Checks whether the offline operation contradicts current server state.
   * Returns a human/machine-readable conflict reason string, or `null` when clean.
   */
  detectConflict(op: SyncOperationContext, tx: Tx): Promise<string | null>;
  /**
   * Applies the operation using the owning domain service inside `tx`.
   * Returns `'APPLIED'` when executed, or `'PENDING'` if the domain service is not yet wired.
   */
  apply(op: SyncOperationContext, tx: Tx): Promise<'APPLIED' | 'PENDING'>;
}
