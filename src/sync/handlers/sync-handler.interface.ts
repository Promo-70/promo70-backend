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
  /**
   * Permission the online mutation for this operation requires. The submitting user needs it on
   * syncOperations, and the reviewer on ACCEPT or CORRECT: `sync.operation.submit` alone does not
   * let anyone run the operation.
   */
  readonly permission: string;
  /** Validates payload shape; throws validationError (VAL-001) if malformed. */
  validatePayload(payload: unknown): void;
  /**
   * Checks whether the offline operation contradicts current server state.
   * Returns a human/machine-readable conflict reason string, or `null` when clean.
   */
  detectConflict(op: SyncOperationContext, tx: Tx): Promise<string | null>;
  /**
   * Applies the operation through the owning domain service inside `tx` and returns `'APPLIED'`.
   * Returns `'PENDING'` without writing anything while that service does not exist yet (the
   * operation stays queued). Business errors (GraphQLError) leave the operation in
   * CONFLICT_DETECTED; write conflicts are retried.
   */
  apply(op: SyncOperationContext, tx: Tx): Promise<'APPLIED' | 'PENDING'>;
}
