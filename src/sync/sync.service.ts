import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { isPublicIdConflict } from '../common/idempotency.js';
import {
  IdempotencyRaceError,
  isRetryable,
  TransactionService,
} from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { DEFAULT_SYNC_MAX_BATCH } from '../config/env.validation.js';
import type { Prisma, SyncQueueLog } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { PARAMETERS } from '../system-parameters/system-parameters.rules.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import {
  SYNC_HANDLERS,
  type SyncHandler,
  type SyncOperationContext,
} from './handlers/sync-handler.interface.js';
import { SYNC_REPOSITORY, type SyncRepository } from './sync.repository.js';
import {
  assertValidUuid,
  canonicalJson,
  isOfflineTtlExceeded,
  parseCreatedOfflineAt,
  validateBatchMeta,
  validateResolutionInput,
} from './sync.rules.js';
import {
  type ResolveSyncOperationInput,
  type SyncBatchInput,
  type SyncOperationInput,
  type SyncOperationResult,
  SyncOperationResultStatus,
  type SyncOperationsFilterInput,
  SyncOperationType,
  SyncResolutionDecision,
} from './sync.types.js';

export type Can = (permission: string) => boolean;

export interface SyncCaller {
  actor: AuditActor;
  /** Effective permissions of the caller, wildcards included. */
  can: Can;
}

/** Codes of the business errors an operation can end with; anything else is an infrastructure failure. */
const BUSINESS_CODES = new Set(['VAL-001', 'CONFLICT', 'NOT_FOUND']);
const REJECTION_CODES = new Set([...BUSINESS_CODES, 'FORBIDDEN']);

/** Carries a business error out of the transaction so it rolls back, then is stored as the conflict. */
class SyncApplyRollbackError extends Error {
  constructor(readonly conflictReason: string) {
    super(conflictReason);
  }
}

interface ValidOperation {
  index: number;
  publicId: string;
  operationType: SyncOperationType;
  payload: unknown;
  createdOfflineAt: Date;
  handler: SyncHandler;
}

/**
 * Offline operation intake, idempotency, conflict detection, and manual review (PL-01).
 */
@Injectable()
export class SyncService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  private readonly handlersByType: Map<SyncOperationType, SyncHandler>;
  private readonly maxBatch: number;

  constructor(
    @Inject(SYNC_REPOSITORY) private readonly repo: SyncRepository,
    @Inject(SYNC_HANDLERS) handlers: SyncHandler[],
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly params: SystemParameterService,
    config: ConfigService,
  ) {
    this.handlersByType = new Map(handlers.map((h) => [h.type, h]));
    this.maxBatch =
      config.get<number>('SYNC_MAX_BATCH') ?? DEFAULT_SYNC_MAX_BATCH;
  }

  /**
   * Processes a batch of offline operations from one device in `createdOfflineAt` order (RT-04).
   * Each operation runs in its own transaction, and a refused operation (bad data, no permission,
   * an identifier already used) comes back as REJECTED with its error without stopping the others.
   * Results are returned in the order the operations were sent.
   */
  async syncBatch(
    input: SyncBatchInput,
    caller: SyncCaller,
  ): Promise<SyncOperationResult[]> {
    const { deviceId } = validateBatchMeta(
      input.deviceId,
      input.operations,
      this.maxBatch,
    );

    const results: SyncOperationResult[] = [];
    const valid: ValidOperation[] = [];
    const receivedAt = this.now();
    input.operations.forEach((op, index) => {
      try {
        valid.push(this.precheck(op, index, receivedAt, caller));
      } catch (error) {
        results[index] = rejected(rawPublicId(op), error);
      }
    });

    // RT-04: process in chronological order of createdOfflineAt
    valid.sort(
      (a, b) => a.createdOfflineAt.getTime() - b.createdOfflineAt.getTime(),
    );

    const maxTtlHours =
      valid.length > 0 ? await this.resolveOfflineMaxTtlHours() : 0;
    for (const op of valid) {
      try {
        results[op.index] = await this.processOperation(
          op,
          deviceId,
          caller.actor,
          maxTtlHours,
        );
      } catch (error) {
        results[op.index] = rejected(op.publicId, error);
      }
    }

    return results;
  }

  async list(
    filter: SyncOperationsFilterInput | null | undefined,
    caller: SyncCaller,
    skip?: number | null,
    take?: number | null,
  ): Promise<SyncQueueLog[]> {
    const p = page(skip, take);
    // RT-07: users without sync.operation.review only see their own operations
    const scopedUserId = caller.can('sync.operation.review')
      ? (filter?.userId ?? null)
      : caller.actor.userId;

    return this.repo.list(
      {
        status: filter?.status ?? null,
        userId: scopedUserId,
        deviceId: filter?.deviceId?.trim() || null,
      },
      p.skip,
      p.take,
    );
  }

  async findOne(publicId: string, caller: SyncCaller): Promise<SyncQueueLog> {
    const cleanId = assertValidUuid(publicId, 'publicId');
    const found = await this.repo.findByPublicId(cleanId);
    if (!found) throw notFoundError();
    if (
      !caller.can('sync.operation.review') &&
      found.userId !== caller.actor.userId
    ) {
      throw notFoundError();
    }
    return found;
  }

  /**
   * Resolves a sync operation currently in CONFLICT_DETECTED:
   * - ACCEPT: applies the original payload and marks RESOLVED_MANUALLY (audit APPROVE)
   * - CORRECT: validates and applies correctedPayload and marks RESOLVED_MANUALLY (audit UPDATE)
   * - DISCARD: marks DISCARDED without applying (audit REJECT)
   * ACCEPT and CORRECT need the operation's own permission (the reviewer runs it) and an operation
   * type the server can apply: when the handler answers PENDING the resolution is refused.
   */
  async resolve(
    input: ResolveSyncOperationInput,
    caller: SyncCaller,
  ): Promise<SyncQueueLog> {
    const cleanId = assertValidUuid(input.publicId, 'publicId');
    const { reason } = validateResolutionInput(
      input.decision,
      input.correctedPayload,
      input.reason,
    );
    const actor = caller.actor;

    return this.transactions.run(async (tx) => {
      // Locked so two reviewers resolving at once run one after the other.
      const existing = await this.repo.findForUpdate(cleanId, tx);
      if (!existing) throw notFoundError();
      if (existing.status !== 'CONFLICT_DETECTED') {
        throw conflictError('publicId', t('errors.sync.notInConflict'));
      }

      const resolvedAt = this.now();
      const oldValues = {
        status: existing.status,
        payload: existing.payload,
        conflictReason: existing.conflictReason,
      };

      if (input.decision === SyncResolutionDecision.DISCARD) {
        const updated = await this.repo.update(
          existing.id,
          {
            status: 'DISCARDED',
            reviewedBy: actor.userId,
            resolvedAt,
          },
          tx,
        );
        await this.audit.record(
          actor,
          {
            action: 'REJECT',
            entityName: 'SyncQueueLog',
            entityPublicId: updated.publicId,
            oldValues,
            newValues: { status: updated.status, decision: input.decision },
            reason,
          },
          tx,
        );
        return updated;
      }

      const opType = existing.operationType as SyncOperationType;
      const handler = this.handlersByType.get(opType);
      if (!handler) {
        throw conflictError('decision', t('errors.sync.notApplicable'));
      }
      if (!caller.can(handler.permission)) throw forbidden();

      const nextPayload =
        input.decision === SyncResolutionDecision.CORRECT
          ? input.correctedPayload
          : existing.payload;
      if (input.decision === SyncResolutionDecision.CORRECT) {
        handler.validatePayload(nextPayload);
      }

      const outcome = await handler.apply(
        {
          publicId: existing.publicId,
          operationType: opType,
          payload: nextPayload,
          createdOfflineAt: existing.createdOfflineAt,
          deviceId: existing.deviceId,
          actor,
        },
        tx,
      );
      // No domain service yet (QUICK_ORDER, INVENTORY_COUNT): nothing was applied, so it cannot be
      // marked resolved. It can only be discarded.
      if (outcome === 'PENDING') {
        throw conflictError('decision', t('errors.sync.notApplicable'));
      }

      const updated = await this.repo.update(
        existing.id,
        {
          status: 'RESOLVED_MANUALLY',
          conflictReason: null,
          ...(input.decision === SyncResolutionDecision.CORRECT
            ? { payload: nextPayload as Prisma.InputJsonValue }
            : {}),
          reviewedBy: actor.userId,
          resolvedAt,
        },
        tx,
      );

      await this.audit.record(
        actor,
        {
          action:
            input.decision === SyncResolutionDecision.ACCEPT
              ? 'APPROVE'
              : 'UPDATE',
          entityName: 'SyncQueueLog',
          entityPublicId: updated.publicId,
          oldValues,
          newValues: {
            status: updated.status,
            payload: updated.payload,
            decision: input.decision,
          },
          reason,
        },
        tx,
      );

      return updated;
    });
  }

  /** Checks one operation without touching the database; throws the error it is rejected with. */
  private precheck(
    op: SyncOperationInput,
    index: number,
    receivedAt: Date,
    caller: SyncCaller,
  ): ValidOperation {
    const publicId = assertValidUuid(op.publicId, 'publicId');
    const handler = this.handlersByType.get(op.operationType);
    if (!handler) throw validationError('operationType', 'INVALID');
    const createdOfflineAt = parseCreatedOfflineAt(
      op.createdOfflineAt,
      receivedAt,
    );
    // The operation runs as the submitting user: same permission as its online mutation.
    if (!caller.can(handler.permission)) throw forbidden();
    handler.validatePayload(op.payload);
    return {
      index,
      publicId,
      operationType: op.operationType,
      payload: op.payload,
      createdOfflineAt,
      handler,
    };
  }

  private async processOperation(
    op: ValidOperation,
    deviceId: string,
    actor: AuditActor,
    maxTtlHours: number,
  ): Promise<SyncOperationResult> {
    const { handler } = op;
    const ctx: SyncOperationContext = {
      publicId: op.publicId,
      operationType: op.operationType,
      payload: op.payload,
      createdOfflineAt: op.createdOfflineAt,
      deviceId,
      actor,
    };
    const newRow = (
      status: 'PENDING' | 'CONFLICT_DETECTED',
      conflictReason: string | null,
    ) => ({
      publicId: op.publicId,
      userId: actor.userId,
      deviceId,
      operationType: op.operationType,
      payload: op.payload as Prisma.InputJsonValue,
      status,
      conflictReason,
      createdOfflineAt: op.createdOfflineAt,
      syncedAt: this.now(),
    });

    try {
      return await this.transactions.run(async (tx) => {
        const existing = await this.repo.findByPublicId(op.publicId, tx);
        if (existing)
          return stored(this.checkResend(existing, op, deviceId, actor));

        // RT-05: TTL exceeded -> CONFLICT_DETECTED without applying
        if (
          isOfflineTtlExceeded(op.createdOfflineAt, this.now(), maxTtlHours)
        ) {
          return stored(
            await this.createIdempotent(
              newRow('CONFLICT_DETECTED', 'OFFLINE_TTL_EXCEEDED'),
              tx,
            ),
          );
        }

        const conflict = await handler.detectConflict(ctx, tx);
        if (conflict) {
          return stored(
            await this.createIdempotent(
              newRow('CONFLICT_DETECTED', conflict),
              tx,
            ),
          );
        }

        // Insert queue log first so a concurrent race hits public_id UNIQUE before applying
        const row = await this.createIdempotent(newRow('PENDING', null), tx);

        let outcome: 'APPLIED' | 'PENDING';
        try {
          outcome = await handler.apply(ctx, tx);
        } catch (error) {
          // Write conflicts and publicId races: TransactionService runs the whole operation again.
          if (isRetryable(error)) throw error;
          // Business refusal (stock, status, data): roll back and store it for review.
          if (isBusinessError(error)) {
            throw new SyncApplyRollbackError(conflictReasonOf(error));
          }
          throw error;
        }
        // Domain service not available yet: the operation stays queued as PENDING.
        if (outcome === 'PENDING') return stored(row);

        const applied = await this.repo.update(
          row.id,
          { status: 'APPLIED' },
          tx,
        );
        await this.audit.record(
          actor,
          {
            action: 'CREATE',
            entityName: 'SyncQueueLog',
            entityPublicId: applied.publicId,
            newValues: {
              operationType: applied.operationType,
              deviceId: applied.deviceId,
              status: applied.status,
            },
          },
          tx,
        );
        return stored(applied);
      });
    } catch (error) {
      if (!(error instanceof SyncApplyRollbackError)) throw error;
      // Persist the rolled-back failure as CONFLICT_DETECTED in a clean transaction
      return this.transactions.run(async (tx) => {
        const existing = await this.repo.findByPublicId(op.publicId, tx);
        if (existing)
          return stored(this.checkResend(existing, op, deviceId, actor));
        return stored(
          await this.createIdempotent(
            newRow('CONFLICT_DETECTED', error.conflictReason),
            tx,
          ),
        );
      });
    }
  }

  /**
   * A publicId already stored: the same operation sent again gets its current status; another
   * user's identifier, or the same identifier with other data, is refused.
   */
  private checkResend(
    existing: SyncQueueLog,
    op: ValidOperation,
    deviceId: string,
    actor: AuditActor,
  ): SyncQueueLog {
    if (existing.userId !== actor.userId) {
      throw conflictError('publicId', t('errors.sync.foreignPublicId'));
    }
    // A CORRECT resolution replaces the stored payload: the device still resends its original.
    const samePayload =
      existing.status === 'RESOLVED_MANUALLY' ||
      canonicalJson(existing.payload) === canonicalJson(op.payload);
    if (
      existing.operationType !== op.operationType ||
      existing.deviceId !== deviceId ||
      !samePayload
    ) {
      throw conflictError(
        'publicId',
        t('errors.transaction.idempotencyMismatch'),
      );
    }
    return existing;
  }

  private async createIdempotent(
    data: Parameters<SyncRepository['create']>[0],
    tx: Parameters<SyncRepository['create']>[1],
  ): Promise<SyncQueueLog> {
    try {
      return await this.repo.create(data, tx);
    } catch (error) {
      if (isPublicIdConflict(error)) throw new IdempotencyRaceError(error);
      throw error;
    }
  }

  /** OFFLINE_MAX_TTL_HOURS system parameter; its seed default only when the row is missing. */
  private async resolveOfflineMaxTtlHours(): Promise<number> {
    try {
      return await this.params.get('OFFLINE_MAX_TTL_HOURS');
    } catch (error) {
      if (
        error instanceof GraphQLError &&
        error.extensions.code === 'NOT_FOUND'
      ) {
        const definition = PARAMETERS.OFFLINE_MAX_TTL_HOURS;
        return definition.parse(definition.initial);
      }
      throw error;
    }
  }
}

function forbidden(): GraphQLError {
  return new GraphQLError(t('errors.sync.operationForbidden'), {
    extensions: { code: 'FORBIDDEN', details: { field: 'operationType' } },
  });
}

function isBusinessError(error: unknown): error is GraphQLError {
  return (
    error instanceof GraphQLError &&
    BUSINESS_CODES.has(String(error.extensions.code))
  );
}

/** Code and details of the error, not its translated message: e.g. `CONFLICT {"field":"purchaseId"}`. */
function conflictReasonOf(error: GraphQLError): string {
  const details = error.extensions.details;
  return details === undefined
    ? String(error.extensions.code)
    : `${String(error.extensions.code)} ${JSON.stringify(details)}`;
}

function stored(row: SyncQueueLog): SyncOperationResult {
  return {
    publicId: row.publicId,
    status: row.status as SyncOperationResultStatus,
    conflictReason: row.conflictReason,
    error: null,
  };
}

/** REJECTED result for a business refusal; any other error is rethrown and fails the request. */
function rejected(publicId: string, error: unknown): SyncOperationResult {
  if (
    !(error instanceof GraphQLError) ||
    !REJECTION_CODES.has(String(error.extensions.code))
  ) {
    throw error;
  }
  const details = (error.extensions.details ?? {}) as {
    field?: unknown;
    reason?: unknown;
  };
  return {
    publicId,
    status: SyncOperationResultStatus.REJECTED,
    conflictReason: null,
    error: {
      code: String(error.extensions.code),
      message: error.message,
      field: typeof details.field === 'string' ? details.field : null,
      reason: typeof details.reason === 'string' ? details.reason : null,
    },
  };
}

function rawPublicId(op: SyncOperationInput): string {
  return typeof op.publicId === 'string' ? op.publicId : '';
}
