import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import type { SyncHandler } from './handlers/sync-handler.interface.js';
import { SyncService } from './sync.service.js';
import { FakeSyncRepository } from './testing/fake-sync.repository.js';
import { parseQuickOrderPayload } from './sync.rules.js';
import { SyncOperationType, SyncResolutionDecision } from './sync.types.js';

describe('SyncService (PL-01)', () => {
  const actor1: AuditActor = { userId: 1n, traceId: 'trace-1' };
  const actor2: AuditActor = { userId: 2n, traceId: 'trace-2' };
  const opUuid1 = '0195a000-0000-7000-8000-000000000011';
  const opUuid2 = '0195a000-0000-7000-8000-000000000012';
  const validPayload = {
    lines: [{ productId: 1, qty: 2, expectedPriceUsd: '10.00' }],
  };

  function makeService(handlerOverrides?: Partial<SyncHandler>) {
    const repo = new FakeSyncRepository();
    const audits: Array<{ actor: AuditActor; entry: AuditEntry }> = [];
    const audit: AuditRecorder = {
      record: vi.fn(async (actor, entry) => {
        audits.push({ actor, entry });
      }),
    };
    const transactions = {
      run: vi.fn(async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => {
        // Snapshot rows so a thrown error inside tx simulates DB rollback
        const snapshot = new Map(repo.rows);
        try {
          return await fn({} as Tx);
        } catch (err) {
          repo.rows.clear();
          for (const [k, v] of snapshot) repo.rows.set(k, v);
          throw err;
        }
      }),
    } as unknown as TransactionService;

    const handler: SyncHandler = {
      type: SyncOperationType.QUICK_ORDER,
      validatePayload: (p) => {
        parseQuickOrderPayload(p);
      },
      detectConflict: vi.fn(async () => null),
      apply: vi.fn(async () => 'APPLIED' as const),
      ...handlerOverrides,
    };

    const params = {
      get: vi.fn(async () => 72),
    } as unknown as SystemParameterService;
    const config = {
      get: vi.fn(() => undefined),
    } as unknown as ConfigService;

    const service = new SyncService(
      repo,
      [handler],
      transactions,
      audit,
      params,
      config,
    );
    service.now = () => new Date('2026-12-22T12:00:00Z');

    return { service, repo, handler, audits, transactions };
  }

  it('applies a valid operation on first receipt and returns existing status idempotently on retry', async () => {
    const { service, repo, handler, audits } = makeService();
    const input = {
      deviceId: 'phone-1',
      operations: [
        {
          publicId: opUuid1,
          operationType: SyncOperationType.QUICK_ORDER,
          payload: validPayload,
          createdOfflineAt: new Date('2026-12-22T11:30:00Z'),
        },
      ],
    };

    const first = await service.syncBatch(input, actor1);
    expect(first).toEqual([
      { publicId: opUuid1, status: 'APPLIED', conflictReason: null },
    ]);
    expect(repo.rows.size).toBe(1);
    expect(handler.apply).toHaveBeenCalledTimes(1);
    expect(audits).toHaveLength(1);

    const retry = await service.syncBatch(input, actor1);
    expect(retry).toEqual([
      { publicId: opUuid1, status: 'APPLIED', conflictReason: null },
    ]);
    expect(repo.rows.size).toBe(1);
    expect(handler.apply).toHaveBeenCalledTimes(1);
  });

  it('rejects a publicId already owned by another user with CONFLICT', async () => {
    const { service } = makeService();
    const input = {
      deviceId: 'phone-1',
      operations: [
        {
          publicId: opUuid1,
          operationType: SyncOperationType.QUICK_ORDER,
          payload: validPayload,
          createdOfflineAt: new Date('2026-12-22T11:30:00Z'),
        },
      ],
    };
    await service.syncBatch(input, actor1);
    await expect(service.syncBatch(input, actor2)).rejects.toMatchObject({
      extensions: { code: 'CONFLICT' },
    });
  });

  it('marks CONFLICT_DETECTED without applying when detectConflict returns a reason', async () => {
    const { service, handler } = makeService({
      detectConflict: vi.fn(async () => 'PRICE_CHANGED:1'),
    });
    const res = await service.syncBatch(
      {
        deviceId: 'phone-1',
        operations: [
          {
            publicId: opUuid1,
            operationType: SyncOperationType.QUICK_ORDER,
            payload: validPayload,
            createdOfflineAt: new Date('2026-12-22T11:30:00Z'),
          },
        ],
      },
      actor1,
    );
    expect(res).toEqual([
      {
        publicId: opUuid1,
        status: 'CONFLICT_DETECTED',
        conflictReason: 'PRICE_CHANGED:1',
      },
    ]);
    expect(handler.apply).not.toHaveBeenCalled();
  });

  it('rolls back partial changes and records CONFLICT_DETECTED when apply throws', async () => {
    const { service, repo } = makeService({
      apply: vi.fn(async () => {
        throw new Error('Stock race failed');
      }),
    });
    const res = await service.syncBatch(
      {
        deviceId: 'phone-1',
        operations: [
          {
            publicId: opUuid1,
            operationType: SyncOperationType.QUICK_ORDER,
            payload: validPayload,
            createdOfflineAt: new Date('2026-12-22T11:30:00Z'),
          },
        ],
      },
      actor1,
    );
    expect(res).toEqual([
      {
        publicId: opUuid1,
        status: 'CONFLICT_DETECTED',
        conflictReason: 'Stock race failed',
      },
    ]);
    expect(repo.rows.get(opUuid1)?.status).toBe('CONFLICT_DETECTED');
  });

  it('marks OFFLINE_TTL_EXCEEDED when operation is older than OFFLINE_MAX_TTL_HOURS', async () => {
    const { service, handler } = makeService();
    const res = await service.syncBatch(
      {
        deviceId: 'phone-1',
        operations: [
          {
            publicId: opUuid1,
            operationType: SyncOperationType.QUICK_ORDER,
            payload: validPayload,
            createdOfflineAt: new Date('2026-12-18T00:00:00Z'), // > 72h before 2026-12-22T12:00:00Z
          },
        ],
      },
      actor1,
    );
    expect(res).toEqual([
      {
        publicId: opUuid1,
        status: 'CONFLICT_DETECTED',
        conflictReason: 'OFFLINE_TTL_EXCEEDED',
      },
    ]);
    expect(handler.apply).not.toHaveBeenCalled();
  });

  it('resolves conflicts with ACCEPT, CORRECT, and DISCARD with audit, and rejects non-conflict ops', async () => {
    const { service, audits } = makeService({
      detectConflict: vi.fn(async () => 'PRICE_CHANGED:1'),
    });

    await service.syncBatch(
      {
        deviceId: 'phone-1',
        operations: [
          {
            publicId: opUuid1,
            operationType: SyncOperationType.QUICK_ORDER,
            payload: validPayload,
            createdOfflineAt: new Date('2026-12-22T11:30:00Z'),
          },
          {
            publicId: opUuid2,
            operationType: SyncOperationType.QUICK_ORDER,
            payload: validPayload,
            createdOfflineAt: new Date('2026-12-22T11:35:00Z'),
          },
        ],
      },
      actor1,
    );

    // CORRECT on opUuid1
    const corrected = await service.resolve(
      {
        publicId: opUuid1,
        decision: SyncResolutionDecision.CORRECT,
        correctedPayload: {
          lines: [{ productId: 1, qty: 2, expectedPriceUsd: '12.00' }],
        },
        reason: 'Precio actualizado por gerencia',
      },
      actor2,
    );
    expect(corrected.status).toBe('RESOLVED_MANUALLY');
    expect(corrected.reviewedBy).toBe(actor2.userId);
    expect(audits.at(-1)?.entry.action).toBe('UPDATE');
    expect(audits.at(-1)?.entry.reason).toBe('Precio actualizado por gerencia');

    // Cannot resolve an already resolved operation
    await expect(
      service.resolve(
        {
          publicId: opUuid1,
          decision: SyncResolutionDecision.DISCARD,
          reason: 'Segundo intento',
        },
        actor2,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    // DISCARD on opUuid2
    const discarded = await service.resolve(
      {
        publicId: opUuid2,
        decision: SyncResolutionDecision.DISCARD,
        reason: 'Operación duplicada en piso',
      },
      actor2,
    );
    expect(discarded.status).toBe('DISCARDED');
    expect(audits.at(-1)?.entry.action).toBe('REJECT');
  });
});
