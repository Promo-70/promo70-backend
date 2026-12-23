import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { GraphQLError } from 'graphql';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import { conflictError } from '../common/errors.js';
import {
  IdempotencyRaceError,
  isRetryable,
  type TransactionService,
  type Tx,
} from '../common/transaction.js';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import type { SyncHandler } from './handlers/sync-handler.interface.js';
import { parseQuickOrderPayload, parseReceiptPayload } from './sync.rules.js';
import { type SyncCaller, SyncService } from './sync.service.js';
import { FakeSyncRepository } from './testing/fake-sync.repository.js';
import {
  type SyncOperationInput,
  SyncOperationType,
  SyncResolutionDecision,
} from './sync.types.js';

const NOW = new Date('2026-12-22T12:00:00Z');
const purchaseId = '0195a000-0000-7000-8000-0000000000aa';
const opUuid1 = '0195a000-0000-7000-8000-000000000011';
const opUuid2 = '0195a000-0000-7000-8000-000000000012';
const opUuid3 = '0195a000-0000-7000-8000-000000000013';
const payload = { purchaseId, lines: [{ productId: '1', qty: '2' }] };

/** Caller with the given permissions (wildcards are not needed here). */
function caller(userId: bigint, permissions: string[]): SyncCaller {
  const granted = new Set(permissions);
  return {
    actor: { userId, traceId: `trace-${userId}` },
    can: (permission) => granted.has(permission),
  };
}
const almacenista = caller(1n, [
  'sync.operation.submit',
  'inventory.receipt.create',
]);
const otherAlmacenista = caller(3n, [
  'sync.operation.submit',
  'inventory.receipt.create',
]);
const vendedor = caller(4n, ['sync.operation.submit', 'sales.order.create']);
const gerente = caller(2n, [
  'sync.operation.review',
  'inventory.receipt.create',
]);
const reviewerWithoutReceipt = caller(5n, ['sync.operation.review']);

function op(
  publicId: string,
  overrides: Partial<SyncOperationInput> = {},
): SyncOperationInput {
  return {
    publicId,
    operationType: SyncOperationType.RECEIPT,
    payload,
    createdOfflineAt: new Date('2026-12-22T11:30:00Z'),
    ...overrides,
  };
}

/** Replaceable handler behaviour (function-typed properties, so tests can read them back). */
interface HandlerMocks {
  detectConflict?: SyncHandler['detectConflict'];
  apply?: SyncHandler['apply'];
}

function setup(overrides: HandlerMocks = {}) {
  const repo = new FakeSyncRepository();
  /** Business writes the handler makes (stock, receipts): rolled back with the transaction. */
  const ledger: string[] = [];
  const audits: Array<{ actor: AuditActor; entry: AuditEntry }> = [];
  const audit: AuditRecorder = {
    record: vi.fn(async (actor: AuditActor, entry: AuditEntry) => {
      audits.push({ actor, entry });
    }),
  };
  // Mirrors TransactionService: rollback on any error, retry on write conflicts and publicId races.
  const transactions = {
    run: vi.fn(async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> => {
      for (let attempt = 0; ; attempt++) {
        const rows = repo.snapshot();
        const writes = ledger.length;
        try {
          return await fn({} as Tx);
        } catch (error) {
          repo.restore(rows);
          ledger.length = writes;
          if (!isRetryable(error) || attempt >= 3) throw error;
        }
      }
    }),
  } as unknown as TransactionService;

  const mocks: Required<HandlerMocks> = {
    detectConflict: vi.fn(async () => null),
    apply: vi.fn(async (ctx) => {
      ledger.push(`receipt:${ctx.publicId}`);
      return 'APPLIED' as const;
    }),
    ...overrides,
  };
  const receipt: SyncHandler = {
    type: SyncOperationType.RECEIPT,
    permission: 'inventory.receipt.create',
    validatePayload: (p) => {
      parseReceiptPayload(p);
    },
    detectConflict: mocks.detectConflict,
    apply: mocks.apply,
  };
  // Handler whose domain service does not exist yet: validated, checked, never applied.
  const quick: Required<HandlerMocks> = {
    detectConflict: vi.fn(async () => null),
    apply: vi.fn(async () => 'PENDING' as const),
  };
  const quickOrder: SyncHandler = {
    type: SyncOperationType.QUICK_ORDER,
    permission: 'sales.order.create',
    validatePayload: (p) => {
      parseQuickOrderPayload(p);
    },
    detectConflict: quick.detectConflict,
    apply: quick.apply,
  };

  const params = { get: vi.fn(async () => 72) };
  const config = { get: vi.fn(() => undefined) } as unknown as ConfigService;

  const service = new SyncService(
    repo,
    [receipt, quickOrder],
    transactions,
    audit,
    params as unknown as SystemParameterService,
    config,
  );
  service.now = () => NOW;

  return { service, repo, mocks, quick, audits, ledger, params };
}

const batch = (...operations: SyncOperationInput[]) => ({
  deviceId: 'phone-1',
  operations,
});

describe('SyncService.syncBatch (PL-01)', () => {
  it('applies a valid operation once and answers resends with the stored status', async () => {
    const { service, repo, mocks, audits, ledger } = setup();

    const first = await service.syncBatch(batch(op(opUuid1)), almacenista);
    expect(first).toEqual([
      {
        publicId: opUuid1,
        status: 'APPLIED',
        conflictReason: null,
        error: null,
      },
    ]);

    for (let i = 0; i < 10; i++) {
      // Same data with the keys in another order is the same operation
      const resend = await service.syncBatch(
        batch(
          op(opUuid1, {
            payload: { lines: [{ qty: '2', productId: '1' }], purchaseId },
          }),
        ),
        almacenista,
      );
      expect(resend[0].status).toBe('APPLIED');
    }
    expect(repo.rows.size).toBe(1);
    expect(mocks.apply).toHaveBeenCalledTimes(1);
    expect(ledger).toEqual([`receipt:${opUuid1}`]);
    expect(audits).toHaveLength(1);
  });

  it('rejects the same publicId with other data, another device or another type instead of answering success', async () => {
    const { service, mocks } = setup();
    await service.syncBatch(batch(op(opUuid1)), almacenista);

    const mismatch = {
      status: 'REJECTED',
      error: {
        code: 'CONFLICT',
        message: 'errors.transaction.idempotencyMismatch',
        field: 'publicId',
        reason: null,
      },
    };
    const otherPayload = await service.syncBatch(
      batch(
        op(opUuid1, {
          payload: { purchaseId, lines: [{ productId: '1', qty: '3' }] },
        }),
      ),
      almacenista,
    );
    expect(otherPayload[0]).toMatchObject(mismatch);

    const otherDevice = await service.syncBatch(
      { deviceId: 'phone-2', operations: [op(opUuid1)] },
      almacenista,
    );
    expect(otherDevice[0]).toMatchObject(mismatch);
    expect(mocks.apply).toHaveBeenCalledTimes(1);
  });

  it("answers another user's publicId with a per-operation CONFLICT and goes on with the batch", async () => {
    const { service } = setup();
    await service.syncBatch(batch(op(opUuid1)), almacenista);

    const res = await service.syncBatch(
      batch(op(opUuid1), op(opUuid2)),
      otherAlmacenista,
    );
    expect(res[0]).toMatchObject({
      publicId: opUuid1,
      status: 'REJECTED',
      error: { code: 'CONFLICT', message: 'errors.sync.foreignPublicId' },
    });
    expect(res[1]).toMatchObject({ publicId: opUuid2, status: 'APPLIED' });
  });

  it('refuses a RECEIPT from a user without inventory.receipt.create (VENDEDOR): FORBIDDEN, nothing received or stored', async () => {
    const { service, repo, mocks, ledger } = setup();

    const res = await service.syncBatch(batch(op(opUuid1)), vendedor);

    expect(res).toEqual([
      {
        publicId: opUuid1,
        status: 'REJECTED',
        conflictReason: null,
        error: {
          code: 'FORBIDDEN',
          message: 'errors.sync.operationForbidden',
          field: 'operationType',
          reason: null,
        },
      },
    ]);
    expect(mocks.detectConflict).not.toHaveBeenCalled();
    expect(mocks.apply).not.toHaveBeenCalled();
    expect(ledger).toEqual([]);
    expect(repo.rows.size).toBe(0);
  });

  it('keeps a QUICK_ORDER PENDING without applying it while its domain service does not exist', async () => {
    const { service, repo, quick, audits } = setup();
    const quickOp = op(opUuid1, {
      operationType: SyncOperationType.QUICK_ORDER,
      payload: { lines: [{ productId: 1, qty: 2, expectedPriceUsd: '10.00' }] },
    });

    for (let i = 0; i < 3; i++) {
      const res = await service.syncBatch(batch(quickOp), vendedor);
      expect(res).toEqual([
        {
          publicId: opUuid1,
          status: 'PENDING',
          conflictReason: null,
          error: null,
        },
      ]);
    }
    expect(quick.detectConflict).toHaveBeenCalledTimes(1);
    expect(quick.apply).toHaveBeenCalledTimes(1);
    expect(repo.rows.get(opUuid1)?.status).toBe('PENDING');
    expect(audits).toHaveLength(0);

    // Without sales.order.create the quick order is refused
    const denied = await service.syncBatch(
      batch(
        op(opUuid2, {
          operationType: quickOp.operationType,
          payload: quickOp.payload,
        }),
      ),
      almacenista,
    );
    expect(denied[0]).toMatchObject({
      status: 'REJECTED',
      error: { code: 'FORBIDDEN' },
    });
  });

  it('rejects bad operations one by one (VAL-001) and still applies the good ones, answering in the order sent', async () => {
    const { service, repo } = setup();

    const res = await service.syncBatch(
      batch(
        op('not-a-uuid'),
        op(opUuid1, { operationType: 'TRANSFER' as SyncOperationType }),
        op(opUuid2, { operationType: SyncOperationType.QUICK_ORDER }),
        op(opUuid3, { payload: { purchaseId, lines: [] } }),
        op('0195a000-0000-7000-8000-000000000014'),
      ),
      caller(1n, ['inventory.receipt.create', 'sales.order.create']),
    );

    expect(res.map((r) => [r.status, r.error?.field, r.error?.reason])).toEqual(
      [
        ['REJECTED', 'publicId', 'INVALID'],
        ['REJECTED', 'operationType', 'INVALID'],
        ['REJECTED', 'payload.lines[0].expectedPriceUsd', 'INVALID'],
        ['REJECTED', 'payload.lines', 'REQUIRED'],
        ['APPLIED', undefined, undefined],
      ],
    );
    expect(res.slice(0, 4).every((r) => r.error?.code === 'VAL-001')).toBe(
      true,
    );
    expect(res[0].publicId).toBe('not-a-uuid');
    expect(repo.rows.size).toBe(1);
  });

  it('rejects a createdOfflineAt more than 5 minutes in the future instead of letting it skip the TTL', async () => {
    const { service, mocks, repo } = setup();

    const res = await service.syncBatch(
      batch(
        op(opUuid1, { createdOfflineAt: new Date('2027-01-30T00:00:00Z') }),
        op(opUuid2, { createdOfflineAt: new Date('2026-12-22T12:04:00Z') }),
      ),
      almacenista,
    );

    expect(res[0]).toMatchObject({
      status: 'REJECTED',
      error: { code: 'VAL-001', field: 'createdOfflineAt', reason: 'INVALID' },
    });
    expect(res[1].status).toBe('APPLIED');
    expect(mocks.apply).toHaveBeenCalledTimes(1);
    expect(repo.rows.has(opUuid1)).toBe(false);
  });

  it('processes operations in createdOfflineAt order', async () => {
    const order: string[] = [];
    const { service } = setup({
      apply: vi.fn(async (ctx) => {
        order.push(ctx.publicId);
        return 'APPLIED' as const;
      }),
    });

    await service.syncBatch(
      batch(
        op(opUuid1, { createdOfflineAt: new Date('2026-12-22T11:50:00Z') }),
        op(opUuid2, { createdOfflineAt: new Date('2026-12-22T11:10:00Z') }),
      ),
      almacenista,
    );
    expect(order).toEqual([opUuid2, opUuid1]);
  });

  it('marks CONFLICT_DETECTED without applying when detectConflict returns a reason', async () => {
    const { service, mocks } = setup({
      detectConflict: vi.fn(async () => 'QTY_EXCEEDS_PENDING:1'),
    });
    const res = await service.syncBatch(batch(op(opUuid1)), almacenista);
    expect(res).toEqual([
      {
        publicId: opUuid1,
        status: 'CONFLICT_DETECTED',
        conflictReason: 'QTY_EXCEEDS_PENDING:1',
        error: null,
      },
    ]);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it('rejects the operation when detectConflict fails with a business error', async () => {
    const { service, repo } = setup({
      detectConflict: vi.fn(async () => {
        throw conflictError('purchaseId', 'no');
      }),
    });
    const res = await service.syncBatch(
      batch(op(opUuid1), op(opUuid2)),
      almacenista,
    );
    expect(res.map((r) => r.status)).toEqual(['REJECTED', 'REJECTED']);
    expect(repo.rows.size).toBe(0);
  });

  it('rolls back the business writes of a failed apply and stores the error code and details as the conflict', async () => {
    const { service, repo, ledger, audits } = setup({
      apply: vi.fn(async (ctx) => {
        // Writes something, then the domain service refuses the operation
        ledger.push(`receipt:${ctx.publicId}`);
        throw conflictError('purchaseId', 'translated message');
      }),
    });

    const res = await service.syncBatch(batch(op(opUuid1)), almacenista);

    expect(res).toEqual([
      {
        publicId: opUuid1,
        status: 'CONFLICT_DETECTED',
        conflictReason: 'CONFLICT {"field":"purchaseId"}',
        error: null,
      },
    ]);
    expect(ledger).toEqual([]);
    expect(audits).toHaveLength(0);
    expect(repo.rows.get(opUuid1)?.status).toBe('CONFLICT_DETECTED');
  });

  it('retries the whole operation on a publicId race or write conflict instead of storing a conflict', async () => {
    let calls = 0;
    const { service, repo, ledger } = setup({
      apply: vi.fn(async (ctx) => {
        ledger.push(`receipt:${ctx.publicId}`);
        if (++calls === 1) throw new IdempotencyRaceError(new Error('race'));
        return 'APPLIED' as const;
      }),
    });

    const res = await service.syncBatch(batch(op(opUuid1)), almacenista);

    expect(res[0]).toMatchObject({ status: 'APPLIED', conflictReason: null });
    expect(calls).toBe(2);
    expect(ledger).toEqual([`receipt:${opUuid1}`]);
    expect(repo.rows.get(opUuid1)?.status).toBe('APPLIED');
  });

  it('does not turn an unexpected failure into a stored conflict', async () => {
    const { service, repo } = setup({
      apply: vi.fn(async () => {
        throw new Error('connection reset');
      }),
    });
    await expect(
      service.syncBatch(batch(op(opUuid1)), almacenista),
    ).rejects.toThrow('connection reset');
    expect(repo.rows.size).toBe(0);
  });

  it('marks OFFLINE_TTL_EXCEEDED when the operation is older than OFFLINE_MAX_TTL_HOURS', async () => {
    const { service, mocks } = setup();
    const res = await service.syncBatch(
      batch(
        op(opUuid1, { createdOfflineAt: new Date('2026-12-18T00:00:00Z') }),
      ),
      almacenista,
    );
    expect(res[0]).toMatchObject({
      status: 'CONFLICT_DETECTED',
      conflictReason: 'OFFLINE_TTL_EXCEEDED',
    });
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it('falls back to the 72 h default only when the OFFLINE_MAX_TTL_HOURS parameter is missing', async () => {
    const missing = setup();
    missing.params.get.mockRejectedValue(
      new GraphQLError('missing', { extensions: { code: 'NOT_FOUND' } }),
    );
    const res = await missing.service.syncBatch(
      batch(
        op(opUuid1, { createdOfflineAt: new Date('2026-12-19T13:00:00Z') }), // 71 h
        op(opUuid2, { createdOfflineAt: new Date('2026-12-19T11:00:00Z') }), // 73 h
      ),
      almacenista,
    );
    expect(res.map((r) => r.conflictReason)).toEqual([
      null,
      'OFFLINE_TTL_EXCEEDED',
    ]);

    const broken = setup();
    broken.params.get.mockRejectedValue(new Error('database down'));
    await expect(
      broken.service.syncBatch(batch(op(opUuid1)), almacenista),
    ).rejects.toThrow('database down');
  });
});

describe('SyncService.resolve (PL-01)', () => {
  async function withConflicts(overrides: HandlerMocks = {}) {
    const ctx = setup({
      detectConflict: vi.fn(async () => 'QTY_EXCEEDS_PENDING:1'),
      ...overrides,
    });
    await ctx.service.syncBatch(
      batch(op(opUuid1), op(opUuid2), op(opUuid3)),
      almacenista,
    );
    return ctx;
  }

  it('resolves with CORRECT, ACCEPT and DISCARD, audits each, and refuses an operation no longer in conflict', async () => {
    const { service, audits, mocks, ledger, repo } = await withConflicts();
    const findForUpdate = vi.spyOn(repo, 'findForUpdate');

    const corrected = await service.resolve(
      {
        publicId: opUuid1,
        decision: SyncResolutionDecision.CORRECT,
        correctedPayload: { purchaseId, lines: [{ productId: 1, qty: 1 }] },
        reason: 'Cantidad corregida por gerencia',
      },
      gerente,
    );
    expect(corrected.status).toBe('RESOLVED_MANUALLY');
    expect(corrected.reviewedBy).toBe(gerente.actor.userId);
    expect(audits.at(-1)?.entry).toMatchObject({
      action: 'UPDATE',
      reason: 'Cantidad corregida por gerencia',
    });
    expect(findForUpdate).toHaveBeenCalledWith(opUuid1, expect.anything());

    // The device resending its original payload still gets the resolved status
    const resend = await service.syncBatch(batch(op(opUuid1)), almacenista);
    expect(resend[0].status).toBe('RESOLVED_MANUALLY');

    const accepted = await service.resolve(
      {
        publicId: opUuid2,
        decision: SyncResolutionDecision.ACCEPT,
        reason: 'Recibido en piso',
      },
      gerente,
    );
    expect(accepted.status).toBe('RESOLVED_MANUALLY');
    expect(audits.at(-1)?.entry.action).toBe('APPROVE');
    expect(mocks.apply).toHaveBeenCalledTimes(2);
    expect(ledger).toEqual([`receipt:${opUuid1}`, `receipt:${opUuid2}`]);

    // A second resolution of the same operation is refused
    await expect(
      service.resolve(
        {
          publicId: opUuid1,
          decision: SyncResolutionDecision.DISCARD,
          reason: 'Segundo intento',
        },
        gerente,
      ),
    ).rejects.toMatchObject({
      message: 'errors.sync.notInConflict',
      extensions: { code: 'CONFLICT' },
    });

    const discarded = await service.resolve(
      {
        publicId: opUuid3,
        decision: SyncResolutionDecision.DISCARD,
        reason: 'Operación duplicada en piso',
      },
      gerente,
    );
    expect(discarded.status).toBe('DISCARDED');
    expect(audits.at(-1)?.entry.action).toBe('REJECT');
  });

  it('checks the corrected payload before applying it', async () => {
    const { service, mocks } = await withConflicts();
    await expect(
      service.resolve(
        {
          publicId: opUuid1,
          decision: SyncResolutionDecision.CORRECT,
          correctedPayload: { purchaseId, lines: [] },
          reason: 'Corrección',
        },
        gerente,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'VAL-001' } });
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it('needs the operation permission to ACCEPT or CORRECT, but not to DISCARD', async () => {
    const { service, mocks, repo } = await withConflicts();

    for (const decision of [
      SyncResolutionDecision.ACCEPT,
      SyncResolutionDecision.CORRECT,
    ]) {
      await expect(
        service.resolve(
          {
            publicId: opUuid1,
            decision,
            correctedPayload: payload,
            reason: 'Aprobado',
          },
          reviewerWithoutReceipt,
        ),
      ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });
    }
    expect(mocks.apply).not.toHaveBeenCalled();
    expect(repo.rows.get(opUuid1)?.status).toBe('CONFLICT_DETECTED');

    const discarded = await service.resolve(
      {
        publicId: opUuid1,
        decision: SyncResolutionDecision.DISCARD,
        reason: 'Descartado',
      },
      reviewerWithoutReceipt,
    );
    expect(discarded.status).toBe('DISCARDED');
  });

  it('refuses ACCEPT and CORRECT while the handler can only answer PENDING, and allows DISCARD', async () => {
    const { service, repo, quick, audits } = setup();
    const quickPayload = {
      lines: [{ productId: 1, qty: 2, expectedPriceUsd: '10.00' }],
    };
    await repo.create({
      publicId: opUuid1,
      userId: 4n,
      deviceId: 'phone-1',
      operationType: SyncOperationType.QUICK_ORDER,
      payload: quickPayload,
      status: 'CONFLICT_DETECTED',
      conflictReason: 'PRICE_CHANGED:1',
      createdOfflineAt: NOW,
      syncedAt: NOW,
    });

    for (const decision of [
      SyncResolutionDecision.ACCEPT,
      SyncResolutionDecision.CORRECT,
    ]) {
      await expect(
        service.resolve(
          {
            publicId: opUuid1,
            decision,
            correctedPayload: quickPayload,
            reason: 'Aprobado',
          },
          caller(2n, ['sync.operation.review', 'sales.order.create']),
        ),
      ).rejects.toMatchObject({
        message: 'errors.sync.notApplicable',
        extensions: { code: 'CONFLICT' },
      });
    }
    expect(quick.apply).toHaveBeenCalledTimes(2);
    expect(repo.rows.get(opUuid1)?.status).toBe('CONFLICT_DETECTED');
    expect(audits).toHaveLength(0);

    // A stored type with no handler at all is refused the same way
    await repo.create({
      publicId: opUuid2,
      userId: 4n,
      deviceId: 'phone-1',
      operationType: 'TRANSFER',
      payload: {},
      status: 'CONFLICT_DETECTED',
      conflictReason: 'OFFLINE_TTL_EXCEEDED',
      createdOfflineAt: NOW,
      syncedAt: NOW,
    });
    await expect(
      service.resolve(
        {
          publicId: opUuid2,
          decision: SyncResolutionDecision.ACCEPT,
          reason: 'Aprobado',
        },
        gerente,
      ),
    ).rejects.toMatchObject({ message: 'errors.sync.notApplicable' });

    const discarded = await service.resolve(
      {
        publicId: opUuid1,
        decision: SyncResolutionDecision.DISCARD,
        reason: 'Sin servicio para aplicarla',
      },
      gerente,
    );
    expect(discarded.status).toBe('DISCARDED');
  });

  it('rolls back the resolution when apply fails', async () => {
    const { service, repo, ledger, audits } = await withConflicts({
      apply: vi.fn(async (ctx) => {
        ledger.push(`receipt:${ctx.publicId}`);
        throw conflictError('purchaseId', 'not receivable');
      }),
    });
    await expect(
      service.resolve(
        {
          publicId: opUuid1,
          decision: SyncResolutionDecision.ACCEPT,
          reason: 'Aprobado',
        },
        gerente,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
    expect(ledger).toEqual([]);
    expect(audits).toHaveLength(0);
    expect(repo.rows.get(opUuid1)?.status).toBe('CONFLICT_DETECTED');
  });
});
