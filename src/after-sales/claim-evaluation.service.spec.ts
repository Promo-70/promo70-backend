import { describe, expect, it, vi } from 'vitest';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService } from '../common/transaction.js';
import { Prisma, type WarrantyClaim } from '../generated/prisma/client.js';
import type { ReceivingService } from '../inventory/receiving.service.js';
import type { CancelSaleService } from '../sales/cancel-sale.service.js';
import { WarrantyResolutionTypeEnum } from './after-sales.types.js';
import { ClaimEvaluationService } from './claim-evaluation.service.js';
import { FakeAfterSalesRepository } from './testing/fake-after-sales.repository.js';

const CLAIM_ID = '01950000-0000-7000-8000-000000000101';
const PICKING_ID = '01950000-0000-7000-8000-000000000201';
const NC_ID = '01950000-0000-7000-8000-000000000301';

const ACTOR: AuditActor = {
  userId: 5n,
  ipAddress: null,
  userAgent: null,
};

function makeClaim(overrides: Partial<WarrantyClaim> = {}): WarrantyClaim {
  const now = new Date('2026-12-10T12:00:00Z');
  return {
    id: 1n,
    publicId: CLAIM_ID,
    claimNumber: 'GAR-2026-000001',
    saleId: 10n,
    saleLineId: 11n,
    customerId: 20n,
    productId: 30n,
    claimedQty: new Prisma.Decimal('2.000'),
    status: 'UNDER_REVIEW',
    customerDeclaredReason: 'Motivo original del cliente',
    evidenceUrls: [],
    verifiedTechnicalCause: null,
    resolutionType: null,
    resolutionNotes: null,
    evaluatedBy: null,
    createdAt: now,
    resolvedAt: null,
    updatedAt: now,
    ...overrides,
  };
}

function setup() {
  const repo = new FakeAfterSalesRepository();
  const audited: AuditEntry[] = [];
  const audit: AuditRecorder = {
    record: async (_actor, entry) => {
      audited.push(entry);
    },
  };
  const transactions = {
    run: async <T>(fn: (tx: unknown) => Promise<T>) => fn({}),
  } as unknown as TransactionService;

  const receiving = {
    receiveReturnInTx: vi.fn(async (_tx, input) => {
      repo.pickings.set(input.publicId, {
        id: 77n,
        pickingType: 'INCOMING_RETURN',
        warrantyClaimId: 1n,
      });
      return { id: 77n, publicId: input.publicId };
    }),
  } as unknown as ReceivingService;

  const cancelSale = {
    issueWarrantyCreditNoteInTx: vi.fn(async (_tx, params) => {
      repo.invoices.set(params.creditNotePublicId, {
        id: 88n,
        warrantyClaimId: params.warrantyClaimId,
      });
      return {
        id: 88n,
        publicId: params.creditNotePublicId,
        documentNumber: 'NC-000001',
        totalUsd: new Prisma.Decimal('100.00'),
        rate: new Prisma.Decimal('50.000000'),
      };
    }),
  } as unknown as CancelSaleService;

  const service = new ClaimEvaluationService(
    repo,
    receiving,
    cancelSale,
    transactions,
    audit,
  );
  service.now = () => new Date('2026-12-12T15:00:00Z');

  return { repo, service, receiving, cancelSale, audited };
}

describe('ClaimEvaluationService (SC-02)', () => {
  it('receives item into custody idempotently, evaluates without overwriting customer reason, and resolves with CREDIT_NOTE', async () => {
    const { repo, service, receiving, cancelSale, audited } = setup();
    repo.seedClaim(makeClaim());

    // 1. Receive item
    const received = await service.receiveWarrantyItem(
      {
        claimPublicId: CLAIM_ID,
        pickingPublicId: PICKING_ID,
        destLocationId: 99n,
      },
      ACTOR,
    );
    expect(received.status).toBe('IN_CUSTODY');
    expect(receiving.receiveReturnInTx).toHaveBeenCalledTimes(1);

    // Idempotent retry with same pickingPublicId returns claim without calling receiving again
    const retryReceive = await service.receiveWarrantyItem(
      {
        claimPublicId: CLAIM_ID,
        pickingPublicId: PICKING_ID,
        destLocationId: 99n,
      },
      ACTOR,
    );
    expect(retryReceive.status).toBe('IN_CUSTODY');
    expect(receiving.receiveReturnInTx).toHaveBeenCalledTimes(1);

    // 2. Evaluate: sets verifiedTechnicalCause without altering customerDeclaredReason (RN-12)
    const evaluated = await service.evaluateWarrantyClaim(
      {
        claimPublicId: CLAIM_ID,
        verifiedTechnicalCause: 'Falla de manufactura comprobada',
      },
      ACTOR,
    );
    expect(evaluated.verifiedTechnicalCause).toBe(
      'Falla de manufactura comprobada',
    );
    expect(evaluated.customerDeclaredReason).toBe(
      'Motivo original del cliente',
    );
    expect(evaluated.evaluatedBy).toBe(ACTOR.userId);

    // 3. Resolve with CREDIT_NOTE
    const resolved = await service.resolveWarrantyClaim(
      {
        claimPublicId: CLAIM_ID,
        resolutionType: WarrantyResolutionTypeEnum.CREDIT_NOTE,
        resolutionNotes: 'Procede garantía: se emite nota de crédito',
        creditNotePublicId: NC_ID,
      },
      ACTOR,
    );
    expect(resolved.status).toBe('RESOLVED');
    expect(resolved.resolutionType).toBe('CREDIT_NOTE');
    expect(resolved.resolvedAt).not.toBeNull();
    expect(cancelSale.issueWarrantyCreditNoteInTx).toHaveBeenCalledTimes(1);

    // Idempotent retry with same creditNotePublicId does not emit a second NC
    const retryResolve = await service.resolveWarrantyClaim(
      {
        claimPublicId: CLAIM_ID,
        resolutionType: WarrantyResolutionTypeEnum.CREDIT_NOTE,
        resolutionNotes: 'Procede garantía: se emite nota de crédito',
        creditNotePublicId: NC_ID,
      },
      ACTOR,
    );
    expect(retryResolve.status).toBe('RESOLVED');
    expect(cancelSale.issueWarrantyCreditNoteInTx).toHaveBeenCalledTimes(1);

    // Different creditNotePublicId on already-resolved claim -> CONFLICT
    await expect(
      service.resolveWarrantyClaim(
        {
          claimPublicId: CLAIM_ID,
          resolutionType: WarrantyResolutionTypeEnum.CREDIT_NOTE,
          resolutionNotes: 'Segundo intento',
          creditNotePublicId: '01950000-0000-7000-8000-000000000399',
        },
        ACTOR,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    expect(audited.map((a) => a.action)).toEqual(['UPDATE', 'UPDATE', 'APPROVE']);
  });

  it('rejects a claim with REJECT audit + reason and blocks invalid state transitions', async () => {
    const { repo, service, audited } = setup();
    repo.seedClaim(makeClaim());

    // Cannot resolve directly from UNDER_REVIEW
    await expect(
      service.resolveWarrantyClaim(
        {
          claimPublicId: CLAIM_ID,
          resolutionType: WarrantyResolutionTypeEnum.REJECTED,
          resolutionNotes: 'Rechazo prematuro',
        },
        ACTOR,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    // Receive then reject
    await service.receiveWarrantyItem(
      {
        claimPublicId: CLAIM_ID,
        pickingPublicId: PICKING_ID,
        destLocationId: 99n,
      },
      ACTOR,
    );

    const rejected = await service.resolveWarrantyClaim(
      {
        claimPublicId: CLAIM_ID,
        resolutionType: WarrantyResolutionTypeEnum.REJECTED,
        resolutionNotes: 'Daño por instalación incorrecta',
      },
      ACTOR,
    );
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.resolutionNotes).toBe('Daño por instalación incorrecta');
    expect(audited[audited.length - 1]).toMatchObject({
      action: 'REJECT',
      reason: 'Daño por instalación incorrecta',
    });
  });

  it('propagates errors from credit note issuance without marking the claim RESOLVED', async () => {
    const { repo, service, cancelSale } = setup();
    repo.seedClaim(makeClaim({ status: 'IN_CUSTODY' }));
    (
      cancelSale.issueWarrantyCreditNoteInTx as ReturnType<typeof vi.fn>
    ).mockRejectedValueOnce(new Error('DB failure mid-flight'));

    await expect(
      service.resolveWarrantyClaim(
        {
          claimPublicId: CLAIM_ID,
          resolutionType: WarrantyResolutionTypeEnum.CREDIT_NOTE,
          resolutionNotes: 'Debe revertir',
          creditNotePublicId: NC_ID,
        },
        ACTOR,
      ),
    ).rejects.toThrow('DB failure mid-flight');

    expect((await repo.findClaimByPublicId(CLAIM_ID))?.status).toBe(
      'IN_CUSTODY',
    );
  });
});
