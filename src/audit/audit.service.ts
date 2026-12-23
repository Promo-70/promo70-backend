import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import type {
  AuditActor,
  AuditEntry,
  AuditRecorder,
  SystemActor,
} from '../common/audit.js';
import {
  getRequestTraceId,
  getRequestUserId,
} from '../common/request-context.js';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  auditPage,
  normalizeAuditPayload,
  validateAuditEntry,
  validateAuditFilter,
  type AuditLogFilterInput,
} from './audit.rules.js';

/**
 * Append-only audit log service (PL-03).
 *
 * - `record()` ONLY inserts inside the caller's active transaction (`tx`), normalizing
 *   payloads, stripping secret fields, and enforcing RN-18 `reason` rules.
 * - Supports both `record(entry, tx)` (reads user & traceId from `RequestContext`) and
 *   `record(actor, entry, tx)` (existing `AuditRecorder` contract).
 * - Read queries (`findMany`, `count`) enforce a mandatory <= 31-day date window and
 *   order by `(createdAt DESC, id DESC)` using the `AuditLog` indexes.
 */
@Injectable()
export class AuditService implements AuditRecorder {
  constructor(private readonly prisma: PrismaService) {}

  record(entry: AuditEntry, tx: Tx): Promise<void>;
  record(
    actor: AuditActor | SystemActor,
    entry: AuditEntry,
    tx: Tx,
  ): Promise<void>;
  async record(
    actorOrEntry: AuditActor | SystemActor | AuditEntry,
    entryOrTx: AuditEntry | Tx,
    maybeTx?: Tx,
  ): Promise<void> {
    let userId: bigint | null;
    let traceId: string;
    let entry: AuditEntry;
    let tx: Tx | undefined;

    if (maybeTx !== undefined) {
      const actor = actorOrEntry as AuditActor | SystemActor;
      entry = entryOrTx as AuditEntry;
      tx = maybeTx;
      userId = actor.userId;
      traceId = actor.traceId || getRequestTraceId() || randomUUID();
    } else {
      entry = actorOrEntry as AuditEntry;
      tx = entryOrTx as Tx;
      userId = getRequestUserId();
      traceId = getRequestTraceId() || randomUUID();
    }

    if (
      !tx ||
      typeof (tx as { auditLog?: { create?: unknown } }).auditLog?.create !==
        'function'
    ) {
      throw new Error(
        'AuditService.record() requires an active transaction client (tx).',
      );
    }

    validateAuditEntry(entry);

    await tx.auditLog.create({
      data: {
        userId,
        action: entry.action,
        entityName: entry.entityName.trim(),
        entityPublicId: entry.entityPublicId,
        oldValues: normalizeAuditPayload(entry.oldValues),
        newValues: normalizeAuditPayload(entry.newValues),
        reason: entry.reason?.trim() || null,
        traceId: traceId.slice(0, 64),
      },
    });
  }

  async findMany(
    filter: AuditLogFilterInput,
    skip?: number | null,
    take?: number | null,
  ) {
    const where = toWhere(filter);
    const page = auditPage(skip, take);
    return this.prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: page.skip,
      take: page.take,
    });
  }

  async count(filter: AuditLogFilterInput): Promise<number> {
    const where = toWhere(filter);
    return this.prisma.auditLog.count({ where });
  }
}

function toWhere(filter: AuditLogFilterInput): Prisma.AuditLogWhereInput {
  const valid = validateAuditFilter(filter);
  return {
    createdAt: { gte: valid.from, lte: valid.to },
    ...(valid.userId !== undefined ? { userId: valid.userId } : {}),
    ...(valid.action !== undefined ? { action: valid.action } : {}),
    ...(valid.entityName !== undefined ? { entityName: valid.entityName } : {}),
    ...(valid.entityPublicId !== undefined
      ? { entityPublicId: valid.entityPublicId }
      : {}),
  };
}
