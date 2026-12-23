import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { t } from '@nestjs/i18n';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import type { Tx } from './transaction.js';

/** APPROVE and REJECT record a decision on a document (SE-06); LOGIN records auth security events (PL-14); PUBLISH makes a technical source visible to the assistant (SE-04); IMPORT writes an approved import batch (PL-19); CONFIRM confirms a counter sale (GC-03). */
export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'APPROVE'
  | 'REJECT'
  | 'LOGIN'
  | 'PUBLISH'
  | 'IMPORT'
  | 'CONFIRM';

/** Who made a change, and the request it came in, for the audit log. */
export interface AuditActor {
  userId: bigint;
  traceId: string;
}

/** Actor of automatic system tasks (reservation expiry): the audit row gets a null user. */
export interface SystemActor {
  userId: null;
  traceId: string;
}

export interface AuditEntry {
  action: AuditAction;
  /** Table affected, e.g. Product, ProductCompatibility. */
  entityName: string;
  entityPublicId: string;
  /** Full row before the change; omitted on CREATE. */
  oldValues?: object | null;
  /** Full row after the change; omitted on DELETE. */
  newValues?: object | null;
  /** Reason required on cancellations, adjustments and approvals (RN-18). */
  reason?: string | null;
}

export const AUDIT_RECORDER = Symbol('AUDIT_RECORDER');

/**
 * Writes the audit log inside the caller's transaction: when recording fails, the change rolls back.
 * PL-03 replaces the implementation (AuditService); callers keep this contract.
 */
export interface AuditRecorder {
  record(
    actor: AuditActor | SystemActor,
    entry: AuditEntry,
    tx: Tx,
  ): Promise<void>;
}

/** Inserts into AuditLog (insert only, RNF-02). */
@Injectable()
export class PrismaAuditRecorder implements AuditRecorder {
  async record(
    actor: AuditActor | SystemActor,
    entry: AuditEntry,
    tx: Tx,
  ): Promise<void> {
    await tx.auditLog.create({
      data: {
        userId: actor.userId,
        action: entry.action,
        entityName: entry.entityName,
        entityPublicId: entry.entityPublicId,
        oldValues: toJson(entry.oldValues),
        newValues: toJson(entry.newValues),
        reason: entry.reason ?? null,
        traceId: actor.traceId,
      },
    });
  }
}

/** Rows as JSON: bigint and Decimal as text, dates as ISO 8601. Missing values become SQL NULL. */
export function toJson(
  value: object | null | undefined,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value == null) return Prisma.DbNull;
  return JSON.parse(
    JSON.stringify(value, (_key, v: unknown) =>
      typeof v === 'bigint' ? v.toString() : v,
    ),
  ) as Prisma.InputJsonValue;
}

/** Longest trace id the audit log keeps (trace_id varchar(64)). */
const MAX_TRACE_ID = 64;

/**
 * The signed-in user plus a trace id for the request: the client's `x-request-id`, the trace id of a
 * W3C `traceparent` header, or a new UUID. UNAUTHENTICATED without a user: changes must name who made them.
 */
export function auditActor(
  user: { id: bigint } | null | undefined,
  context?: {
    req?: { headers?: Record<string, string | string[] | undefined> };
  },
): AuditActor {
  if (!user) {
    throw new GraphQLError(t('errors.auth.signInRequired'), {
      extensions: { code: 'UNAUTHENTICATED' },
    });
  }
  return { userId: user.id, traceId: traceIdOf(context?.req?.headers) };
}

/** The request's trace id, also for visitors (no user needed). */
export function requestTraceId(context?: {
  req?: { headers?: Record<string, string | string[] | undefined> };
}): string {
  return traceIdOf(context?.req?.headers);
}

function traceIdOf(
  headers: Record<string, string | string[] | undefined> = {},
): string {
  const first = (name: string) => {
    const value = headers[name];
    return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
  };
  const requestId = first('x-request-id');
  if (requestId && /^[\w.:-]{1,64}$/.test(requestId)) return requestId;
  const traceparent = first('traceparent')?.split('-')[1];
  if (traceparent && /^[0-9a-f]{32}$/.test(traceparent)) return traceparent;
  return randomUUID().slice(0, MAX_TRACE_ID);
}

/** Tables whose rows the audit helpers lock; the names are constants, never user input. */
export type LockableTable =
  | 'Product'
  | 'ProductCategory'
  | 'ProductAlternateCode'
  | 'ProductEquivalence'
  | 'ProductCompatibility'
  | 'Rate'
  | 'TechnicalSource'
  | 'Partner'
  | 'Sale'
  | 'SyncQueueLog';

/**
 * Locks a row until the transaction ends, so the "before" value written to the audit log is the one
 * the change replaced, even when two edits of the same row run at once.
 */
export async function lockRow(
  tx: Tx,
  table: LockableTable,
  id: bigint,
): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM ${Prisma.raw(`"${table}"`)} WHERE id = ${id} FOR UPDATE`;
}
