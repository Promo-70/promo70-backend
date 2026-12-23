import { randomUUID } from 'node:crypto';
import type {
  AuditActor,
  AuditEntry,
  AuditRecorder,
} from '../../common/audit.js';
import {
  getRequestTraceId,
  getRequestUserId,
} from '../../common/request-context.js';
import type { Tx } from '../../common/transaction.js';
import { normalizeAuditPayload, validateAuditEntry } from '../audit.rules.js';

export interface RecordedAudit {
  userId: bigint | null;
  action: AuditEntry['action'];
  entityName: string;
  entityPublicId: string;
  oldValues: unknown;
  newValues: unknown;
  reason: string | null;
  traceId: string;
}

/** In-memory AuditService / AuditRecorder double for unit tests. */
export class FakeAuditService implements AuditRecorder {
  readonly entries: RecordedAudit[] = [];

  record(entry: AuditEntry, tx: Tx): Promise<void>;
  record(actor: AuditActor, entry: AuditEntry, tx: Tx): Promise<void>;
  async record(
    actorOrEntry: AuditActor | AuditEntry,
    entryOrTx: AuditEntry | Tx,
    maybeTx?: Tx,
  ): Promise<void> {
    let userId: bigint | null;
    let traceId: string;
    let entry: AuditEntry;

    if (maybeTx !== undefined) {
      const actor = actorOrEntry as AuditActor;
      entry = entryOrTx as AuditEntry;
      userId = actor.userId;
      traceId = actor.traceId || getRequestTraceId() || randomUUID();
    } else {
      entry = actorOrEntry as AuditEntry;
      userId = getRequestUserId();
      traceId = getRequestTraceId() || randomUUID();
    }

    validateAuditEntry(entry);

    this.entries.push({
      userId,
      action: entry.action,
      entityName: entry.entityName.trim(),
      entityPublicId: entry.entityPublicId,
      oldValues: normalizeAuditPayload(entry.oldValues),
      newValues: normalizeAuditPayload(entry.newValues),
      reason: entry.reason?.trim() || null,
      traceId: traceId.slice(0, 64),
    });
  }
}
