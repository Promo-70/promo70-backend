import { describe, expect, it, vi } from 'vitest';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import { AfterSalesService } from './after-sales.service.js';
import { FakeAfterSalesRepository } from './testing/fake-after-sales.repository.js';

describe('AfterSalesService (SC-01)', () => {
  const actor1: AuditActor = { userId: 1n, traceId: 't-1' };
  const actor2: AuditActor = { userId: 2n, traceId: 't-2' };
  const customer1 = {
    actor: actor1,
    partnerId: 10n,
    canCreateAny: false,
    canReadAny: false,
  };
  const customer2 = {
    actor: actor2,
    partnerId: 20n,
    canCreateAny: false,
    canReadAny: false,
  };

  const lineUuid = '0195a000-0000-7000-8000-000000000e01';
  const cancelledLineUuid = '0195a000-0000-7000-8000-000000000e02';
  const claimUuid1 = '0195a000-0000-7000-8000-000000000f01';
  const claimUuid2 = '0195a000-0000-7000-8000-000000000f02';

  function makeService(nowIso = '2026-12-20T15:00:00Z') {
    const repo = new FakeAfterSalesRepository();
    repo.seedSaleLine({
      id: 100n,
      publicId: lineUuid,
      saleId: 50n,
      salePublicId: '0195a000-0000-7000-8000-000000000d50',
      saleCustomerId: 10n,
      saleStatus: 'CONFIRMED',
      deliveredAt: new Date('2026-12-01T15:00:00Z'),
      confirmedAt: new Date('2026-12-01T14:00:00Z'),
      productId: 5n,
      warrantyCoverageDays: 30,
      boughtQty: new Prisma.Decimal('3.000'),
    });
    repo.seedSaleLine({
      id: 101n,
      publicId: cancelledLineUuid,
      saleId: 51n,
      salePublicId: '0195a000-0000-7000-8000-000000000d51',
      saleCustomerId: 10n,
      saleStatus: 'CANCELLED',
      deliveredAt: new Date('2026-12-01T15:00:00Z'),
      confirmedAt: new Date('2026-12-01T14:00:00Z'),
      productId: 5n,
      warrantyCoverageDays: 30,
      boughtQty: new Prisma.Decimal('2.000'),
    });

    const transactions = {
      run: vi.fn(async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> =>
        fn({} as Tx),
      ),
    } as unknown as TransactionService;
    const audits: Array<{ actor: AuditActor; entry: AuditEntry }> = [];
    const audit: AuditRecorder = {
      record: vi.fn(async (a, e) => {
        audits.push({ actor: a, entry: e });
      }),
    };

    const service = new AfterSalesService(repo, transactions, audit);
    service.now = () => new Date(nowIso);
    return { service, repo, audits };
  }

  it('opens a claim in UNDER_REVIEW, locks SaleLine, audits CREATE, and is idempotent by publicId', async () => {
    const { service, repo, audits } = makeService();
    const input = {
      publicId: claimUuid1,
      saleLinePublicId: lineUuid,
      claimedQty: '2',
      reason: 'Pieza con defecto de fábrica',
      evidenceUrls: ['https://cdn.example.test/defect.jpg'],
    };

    const first = await service.openWarrantyClaim(input, customer1);
    expect(first.status).toBe('UNDER_REVIEW');
    expect(first.claimedQty.toFixed(3)).toBe('2.000');
    // The Sale first (as its annulment, GC-10), then the SaleLine
    expect(repo.locks.slice(0, 2)).toEqual(['Sale:50', 'SaleLine:100']);
    expect(audits).toHaveLength(1);

    const retry = await service.openWarrantyClaim(input, customer1);
    expect(retry.id).toBe(first.id);
    expect(repo.claims.size).toBe(1);

    // Same publicId with different qty -> CONFLICT
    await expect(
      service.openWarrantyClaim({ ...input, claimedQty: '1' }, customer1),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    // Second claim exceeding remaining qty (1 left) -> CONFLICT
    await expect(
      service.openWarrantyClaim(
        { ...input, publicId: claimUuid2, claimedQty: '2' },
        customer1,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
  });

  it('reads the sale status after locking the sale: an annulment that won the lock blocks the claim', async () => {
    const { service, repo } = makeService();
    // The annulment committed while this request waited for the Sale lock.
    repo.onLockSale = () => {
      repo.saleLines.set(lineUuid, {
        ...repo.saleLines.get(lineUuid)!,
        saleStatus: 'CANCELLED',
      });
    };
    await expect(
      service.openWarrantyClaim(
        {
          publicId: claimUuid1,
          saleLinePublicId: lineUuid,
          claimedQty: '1',
          reason: 'Carrera con la anulación',
        },
        customer1,
      ),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'saleLine' } },
    });
    expect(repo.claims.size).toBe(0);
  });

  it("someone else's claim answers NOT_FOUND; staff with aftersales.claim.read sees it", async () => {
    const { service } = makeService();
    const claim = await service.openWarrantyClaim(
      {
        publicId: claimUuid1,
        saleLinePublicId: lineUuid,
        claimedQty: '1',
        reason: 'Pieza con defecto de fábrica',
      },
      customer1,
    );
    expect((await service.warrantyClaim(claimUuid1, customer1)).id).toBe(
      claim.id,
    );
    await expect(
      service.warrantyClaim(claimUuid1, customer2),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });
    await expect(
      service.warrantyClaim(claimUuid2, customer1),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });
    expect(
      (
        await service.warrantyClaim(claimUuid1, {
          ...customer2,
          canReadAny: true,
        })
      ).id,
    ).toBe(claim.id);
  });

  it('rejects foreign sale with NOT_FOUND, cancelled sale and out-of-coverage with CONFLICT', async () => {
    const { service } = makeService();

    await expect(
      service.openWarrantyClaim(
        {
          publicId: claimUuid1,
          saleLinePublicId: lineUuid,
          claimedQty: '1',
          reason: 'Reclamo ajeno',
        },
        customer2,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });

    await expect(
      service.openWarrantyClaim(
        {
          publicId: claimUuid1,
          saleLinePublicId: cancelledLineUuid,
          claimedQty: '1',
          reason: 'Venta anulada',
        },
        customer1,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    const { service: expiredService } = makeService('2027-01-15T15:00:00Z');
    await expect(
      expiredService.openWarrantyClaim(
        {
          publicId: claimUuid1,
          saleLinePublicId: lineUuid,
          claimedQty: '1',
          reason: 'Fuera de plazo',
        },
        customer1,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
  });
});
