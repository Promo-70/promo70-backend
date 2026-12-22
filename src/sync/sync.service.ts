import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { isPublicIdConflict } from '../common/idempotency.js';
import { IdempotencyRaceError, TransactionService } from '../common/transaction.js';
import {
  DEFAULT_OFFLINE_MAX_TTL_HOURS,
  DEFAULT_SYNC_MAX_BATCH,
} from '../config/env.validation.js';
import type { Prisma, SyncQueueLog } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import {
  SYNC_HANDLERS,
  type SyncHandler,
  type SyncOperationContext,
} from './handlers/sync-handler.interface.js';
import { SYNC_REPOSITORY, type SyncRepository } from './sync.repository.js';
import {
  assertValidUuid,
  isOfflineTtlExceeded,
  validateBatchMeta,
  validateResolutionInput,
} from './sync.rules.js';
import {
  type ResolveSyncOperationInput,
  type SyncBatchInput,
  type SyncOperationInput,
  type SyncOperationResult,
  type SyncOperationsFilterInput,
  SyncOperationType,
  SyncResolutionDecision,
} from './sync.types.js';

export interface SyncCaller {
  actor: AuditActor;
  canReview: boolean;
}

class SyncApplyRollbackError extends Error {
  constructor(readonly conflictReason: string) {
    super(conflictReason);
  }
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
  private readonly fallbackTtlHours: number;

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
    this.fallbackTtlHours =
      config.get<number>('OFFLINE_MAX_TTL_HOURS') ??
      DEFAULT_OFFLINE_MAX_TTL_HOURS;
  }

  /**
   * Processes a batch of offline operations from one device in `createdOfflineAt` order.
   * Each operation runs in its own transaction so a conflict or apply failure in one does not
   * block the remaining operations.
   */
  async syncBatch(
    input: SyncBatchInput,
    actor: AuditActor,
  ): Promise<SyncOperationResult[]> {
    const { deviceId } = validateBatchMeta(
      input.deviceId,
      input.operations,
      this.maxBatch,
    );

    const validated = input.operations.map((op) => {
      const publicId = assertValidUuid(op.publicId, 'publicId');
      const handler = this.getHandler(op.operationType);
      handler.validatePayload(op.payload);
      return {
        ...op,
        publicId,
        createdOfflineAt: new Date(op.createdOfflineAt),
      };
    });

    // RT-04: process in chronological order of createdOfflineAt
    const ordered = [...validated].sort(
      (a, b) => a.createdOfflineAt.getTime() - b.createdOfflineAt.getTime(),
    );

    const maxTtlHours = await this.resolveOfflineMaxTtlHours();
    const results: SyncOperationResult[] = [];

    for (const op of ordered) {
      const result = await this.processOperation(
        op,
        deviceId,
        actor,
        maxTtlHours,
      );
      results.push(result);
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
    const scopedUserId = caller.canReview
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
    if (!caller.canReview && found.userId !== caller.actor.userId) {
      throw notFoundError();
    }
    return found;
  }

  /**
   * Resolves a sync operation currently in CONFLICT_DETECTED:
   * - ACCEPT: applies the original payload and marks RESOLVED_MANUALLY (audit APPROVE)
   * - CORRECT: validates and applies correctedPayload and marks RESOLVED_MANUALLY (audit UPDATE)
   * - DISCARD: marks DISCARDED without applying (audit CANCEL)
   */
  async resolve(
    input: ResolveSyncOperationInput,
    actor: AuditActor,
  ): Promise<SyncQueueLog> {
    const cleanId = assertValidUuid(input.publicId, 'publicId');

    return this.transactions.run(async (tx) => {
      const existing = await this.repo.findByPublicId(cleanId, tx);
      if (!existing) throw notFoundError();
      if (existing.status !== 'CONFLICT_DETECTED') {
        throw conflictError('publicId', t('errors.sync.notInConflict'));
      }

      const opType = existing.operationType as SyncOperationType;
      const handler = this.getHandler(opType);
      const { reason } = validateResolutionInput(
        input.decision,
        input.correctedPayload,
        input.reason,
        opType,
      );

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

      const nextPayload =
        input.decision === SyncResolutionDecision.CORRECT
          ? input.correctedPayload
          : existing.payload;

      await handler.apply(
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

  private async processOperation(
    op: SyncOperationInput & { createdOfflineAt: Date },
    deviceId: string,
    actor: AuditActor,
    maxTtlHours: number,
  ): Promise<SyncOperationResult> {
    const handler = this.getHandler(op.operationType);
    const ctx: SyncOperationContext = {
      publicId: op.publicId,
      operationType: op.operationType,
      payload: op.payload,
      createdOfflineAt: op.createdOfflineAt,
      deviceId,
      actor,
    };

    try {
      return await this.transactions.run(async (tx) => {
        const existing = await this.repo.findByPublicId(op.publicId, tx);
        if (existing) {
          if (existing.userId !== actor.userId) {
            throw conflictError('publicId', t('errors.sync.foreignPublicId'));
          }
          return {
            publicId: existing.publicId,
            status: existing.status,
            conflictReason: existing.conflictReason,
          };
        }

        const syncedAt = this.now();

        // RT-05: TTL exceeded -> CONFLICT_DETECTED without applying
        if (isOfflineTtlExceeded(op.createdOfflineAt, syncedAt, maxTtlHours)) {
          const created = await this.createIdempotent(
            {
              publicId: op.publicId,
              userId: actor.userId,
              deviceId,
              operationType: op.operationType,
              payload: op.payload as Prisma.InputJsonValue,
              status: 'CONFLICT_DETECTED',
              conflictReason: 'OFFLINE_TTL_EXCEEDED',
              createdOfflineAt: op.createdOfflineAt,
              syncedAt,
            },
            tx,
          );
          return {
            publicId: created.publicId,
            status: created.status,
            conflictReason: created.conflictReason,
          };
        }

        const conflict = await handler.detectConflict(ctx, tx);
        if (conflict) {
          const created = await this.createIdempotent(
            {
              publicId: op.publicId,
              userId: actor.userId,
              deviceId,
              operationType: op.operationType,
              payload: op.payload as Prisma.InputJsonValue,
              status: 'CONFLICT_DETECTED',
              conflictReason: conflict,
              createdOfflineAt: op.createdOfflineAt,
              syncedAt,
            },
            tx,
          );
          return {
            publicId: created.publicId,
            status: created.status,
            conflictReason: created.conflictReason,
          };
        }

        // Insert queue log first so a concurrent race hits public_id UNIQUE before applying
        const row = await this.createIdempotent(
          {
            publicId: op.publicId,
            userId: actor.userId,
            deviceId,
            operationType: op.operationType,
            payload: op.payload as Prisma.InputJsonValue,
            status: 'PENDING',
            conflictReason: null,
            createdOfflineAt: op.createdOfflineAt,
            syncedAt,
          },
          tx,
        );

        let outcome: 'APPLIED' | 'PENDING';
        try {
          outcome = await handler.apply(ctx, tx);
        } catch (error) {
          const reason =
            error instanceof Error && error.message
              ? error.message
              : 'APPLY_FAILED';
          // Roll back this transaction so no partial business writes survive
          throw new SyncApplyRollbackError(reason);
        }

        if (outcome === 'APPLIED') {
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
          return {
            publicId: applied.publicId,
            status: applied.status,
            conflictReason: null,
          };
        }

        return {
          publicId: row.publicId,
          status: row.status,
          conflictReason: null,
        };
      });
    } catch (error) {
      if (error instanceof SyncApplyRollbackError) {
        // Persist the rolled-back failure as CONFLICT_DETECTED in a clean transaction
        return this.transactions.run(async (tx) => {
          const existing = await this.repo.findByPublicId(op.publicId, tx);
          if (existing) {
            if (existing.userId !== actor.userId) {
              throw conflictError('publicId', t('errors.sync.foreignPublicId'));
            }
            return {
              publicId: existing.publicId,
              status: existing.status,
              conflictReason: existing.conflictReason,
            };
          }
          const created = await this.createIdempotent(
            {
              publicId: op.publicId,
              userId: actor.userId,
              deviceId,
              operationType: op.operationType,
              payload: op.payload as Prisma.InputJsonValue,
              status: 'CONFLICT_DETECTED',
              conflictReason: error.conflictReason,
              createdOfflineAt: op.createdOfflineAt,
              syncedAt: this.now(),
            },
            tx,
          );
          return {
            publicId: created.publicId,
            status: created.status,
            conflictReason: created.conflictReason,
          };
        });
      }
      throw error;
    }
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

  private getHandler(type: SyncOperationType): SyncHandler {
    const handler = this.handlersByType.get(type);
    if (!handler) {
      throw conflictError(
        'operationType',
        t('errors.sync.unsupportedOperation'),
      );
    }
    return handler;
  }

  private async resolveOfflineMaxTtlHours(): Promise<number> {
    try {
      return await this.params.get('OFFLINE_MAX_TTL_HOURS');
    } catch {
      return this.fallbackTtlHours;
    }
  }
}
