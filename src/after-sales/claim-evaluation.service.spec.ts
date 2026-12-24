import { costingParameters } from '../inventory/testing/costing-parameters.js';
import { describe, expect, it, vi } from 'vitest';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma, type WarrantyClaim } from '../generated/prisma/client.js';
import { InventoryService } from '../inventory/inventory.service.js';
import type { ReceivingService } from '../inventory/receiving.service.js';
import { FakeInventoryRepository } from '../inventory/testing/fake-inventory.repository.js';
import type { CancelSaleService } from '../sales/cancel-sale.service.js';
import { WarrantyResolutionTypeEnum } from './after-sales.types.js';
import { ClaimEvaluationService } from './claim-evaluation.service.js';
import { FakeAfterSalesRepository } from './testing/fake-after-sales.repository.js';

const CLAIM_ID = '01950000-0000-7000-8000-000000000101';
const PICKING_ID = '01950000-0000-7000-8000-000000000201';
const PICKING_ID_2 = '01950000-0000-7000-8000-000000000202';
const NC_ID = '01950000-0000-7000-8000-000000000301';

const ACTOR: AuditActor = { userId: 5n, traceId: 'trace-sc02' };
const CUSTODY = 3n;
const DAMAGED = 2n;
const SHELF = 1n;
const PRODUCT = 30n;

const extensionsOf = async (promise: Promise<unknown>) =>
  (
    (await promise.catch((e: unknown) => e)) as {
      extensions: { code?: string; details?: { field?: string } };
    }
  ).extensions;

function makeClaim(overrides: Partial<WarrantyClaim> = {}): WarrantyClaim {
  const now = new Date('2026-12-10T12:00:00Z');
  return {
    id: 1n,
    publicId: CLAIM_ID,
    claimNumber: 'GAR-2026-000001',
    saleId: 10n,
    saleLineId: 11n,
    customerId: 20n,
    productId: PRODUCT,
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

/**
 * Claims in an in-memory repository; stock in a FakeInventoryRepository behind the real
 * InventoryService (custody, damaged and customer movements); ReceivingService and the GC-10 NC
 * service mocked. A failed transaction rolls both fakes back.
 */
function setup() {
  const repo = new FakeAfterSalesRepository();
  const stock = new FakeInventoryRepository();
  stock.sellable = [
    {
      id: 1n,
      productId: PRODUCT,
      locationId: SHELF,
      lotId: null,
      qtyOnHand: '5',
      qtyReserved: '1',
    },
  ];
  stock.costs.set(PRODUCT, '25.00');
  const inventory = new InventoryService(stock, costingParameters());
  const audited: AuditEntry[] = [];
  const audit: AuditRecorder = {
    record: async (_actor, entry) => {
      audited.push(entry);
    },
  };
  const txOptions: Array<{ timeoutMs?: number } | undefined> = [];
  const transactions = {
    run: async <T>(
      fn: (tx: Tx) => Promise<T>,
      options?: { timeoutMs?: number },
    ) => {
      txOptions.push(options);
      const claims = new Map(repo.claims);
      const quants = new Map(stock.quants);
      const sellable = structuredClone(stock.sellable);
      const pickings = stock.pickings.length;
      const audits = audited.length;
      try {
        return await fn({} as Tx);
      } catch (error) {
        repo.claims.clear();
        for (const [k, v] of claims) repo.claims.set(k, v);
        stock.quants = quants;
        stock.sellable = sellable;
        stock.pickings.length = pickings;
        audited.length = audits;
        throw error;
      }
    },
  } as unknown as TransactionService;

  /** What ReceivingService.syncClaimCustody does: IN_CUSTODY once every unit is back. */
  const sync = (claimPublicId: string) => {
    const claim = repo.claims.get(claimPublicId)!;
    const back = repo.returned.get(claim.id) ?? new Prisma.Decimal(0);
    if (claim.status === 'UNDER_REVIEW' && back.gte(claim.claimedQty)) {
      repo.claims.set(claimPublicId, { ...claim, status: 'IN_CUSTODY' });
      return true;
    }
    return false;
  };
  const receiveReturnInTx = vi.fn(
    async (
      tx: Tx,
      input: {
        publicId: string;
        warrantyClaimId: string;
        destLocationId: bigint;
        lines: Array<{ doneQty: string; lotId: bigint | null }>;
      },
    ) => {
      const claim = repo.claims.get(input.warrantyClaimId)!;
      const qty = input.lines[0].doneQty;
      await stock.addToQuant(tx, {
        productId: claim.productId,
        locationId: input.destLocationId,
        lotId: null,
        condition: 'IN_CUSTODY',
        qty,
      });
      const { picking } = await stock.createPicking(tx, {
        publicId: input.publicId,
        pickingNumber: `DEV-${input.publicId.slice(-3)}`,
        pickingType: 'INCOMING_RETURN',
        sourceLocationId: 951n,
        destLocationId: input.destLocationId,
        purchaseId: null,
        warrantyClaimId: claim.id,
        reasonId: 2n,
        createdBy: ACTOR.userId,
        moves: [
          {
            productId: claim.productId,
            sourceLocationId: 951n,
            destLocationId: input.destLocationId,
            expectedQty: qty,
            doneQty: qty,
            unitCostUsd: '0',
            purchaseLineId: null,
            lines: [
              {
                lotId: null,
                sourceLocationId: 951n,
                destLocationId: input.destLocationId,
                condition: 'IN_CUSTODY',
                qty,
                scannedByCamera: false,
              },
            ],
          },
        ],
      });
      repo.pickings.set(input.publicId, {
        id: picking.id,
        pickingType: 'INCOMING_RETURN',
        warrantyClaimId: claim.id,
      });
      repo.returned.set(
        claim.id,
        (repo.returned.get(claim.id) ?? new Prisma.Decimal(0)).plus(qty),
      );
      sync(input.warrantyClaimId);
      return picking;
    },
  );
  const syncClaimCustody = vi.fn(async (_tx: Tx, claimPublicId: string) =>
    sync(claimPublicId),
  );
  const receiving = {
    receiveReturnInTx,
    syncClaimCustody,
  } as unknown as ReceivingService;

  const issueNc = vi.fn(
    async (
      _tx: Tx,
      params: { creditNotePublicId: string; warrantyClaimId: bigint },
    ) => {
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
    },
  );
  const cancelSale = {
    issueWarrantyCreditNoteInTx: issueNc,
  } as unknown as CancelSaleService;

  const service = new ClaimEvaluationService(
    repo,
    receiving,
    cancelSale,
    inventory,
    transactions,
    audit,
  );
  service.now = () => new Date('2026-12-12T15:00:00Z');

  const receive = (pickingPublicId = PICKING_ID, qty?: string) =>
    service.receiveWarrantyItem(
      {
        claimPublicId: CLAIM_ID,
        pickingPublicId,
        destLocationId: CUSTODY,
        qty,
      },
      ACTOR,
    );
  const evaluate = () =>
    service.evaluateWarrantyClaim(
      {
        claimPublicId: CLAIM_ID,
        verifiedTechnicalCause: 'Falla de manufactura comprobada',
      },
      ACTOR,
    );
  const resolve = (
    resolutionType: WarrantyResolutionTypeEnum,
    resolutionNotes = 'Decisión de postventa',
    creditNotePublicId?: string,
  ) =>
    service.resolveWarrantyClaim(
      {
        claimPublicId: CLAIM_ID,
        resolutionType,
        resolutionNotes,
        creditNotePublicId,
      },
      ACTOR,
    );

  return {
    repo,
    stock,
    service,
    receiveReturnInTx,
    syncClaimCustody,
    issueNc,
    audited,
    txOptions,
    receive,
    evaluate,
    resolve,
  };
}

describe('ClaimEvaluationService (SC-02)', () => {
  it('receives into custody idempotently, evaluates without overwriting the customer reason, approves and executes a CREDIT_NOTE', async () => {
    const {
      repo,
      stock,
      receiveReturnInTx,
      issueNc,
      audited,
      txOptions,
      receive,
      evaluate,
      resolve,
    } = setup();
    repo.seedClaim(makeClaim());

    // 1. Receive: every pending unit by default
    const received = await receive();
    expect(received.status).toBe('IN_CUSTODY');
    expect(receiveReturnInTx).toHaveBeenCalledTimes(1);
    expect(stock.quants.get(`${PRODUCT}|${CUSTODY}||IN_CUSTODY`)).toBe('2');

    // Idempotent retry with same pickingPublicId returns claim without receiving again
    expect((await receive()).status).toBe('IN_CUSTODY');
    expect(receiveReturnInTx).toHaveBeenCalledTimes(1);

    // 2. Evaluate: sets verifiedTechnicalCause without altering customerDeclaredReason (RN-12)
    const evaluated = await evaluate();
    expect(evaluated.verifiedTechnicalCause).toBe(
      'Falla de manufactura comprobada',
    );
    expect(evaluated.customerDeclaredReason).toBe(
      'Motivo original del cliente',
    );
    expect(evaluated.evaluatedBy).toBe(ACTOR.userId);

    // 3. Resolve with CREDIT_NOTE: APPROVED persisted, then RESOLVED
    repo.locks.length = 0;
    const resolved = await resolve(
      WarrantyResolutionTypeEnum.CREDIT_NOTE,
      'Procede garantía: se emite nota de crédito',
      NC_ID,
    );
    expect(resolved).toMatchObject({
      status: 'RESOLVED',
      resolutionType: 'CREDIT_NOTE',
      resolutionNotes: 'Procede garantía: se emite nota de crédito',
    });
    expect(resolved.resolvedAt).not.toBeNull();
    // Sale first, then the claim: the order of the annulment (GC-10)
    expect(repo.locks).toEqual(['Sale:10', 'WarrantyClaim:1']);
    // Stock, NC and audits in one transaction: longer timeout than the default (P2028 on a slow DB)
    expect(txOptions.at(-1)).toEqual({ timeoutMs: 30_000 });
    expect(issueNc).toHaveBeenCalledTimes(1);
    expect(issueNc).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        saleId: 10n,
        warrantyClaimId: 1n,
        productId: PRODUCT,
        creditNotePublicId: NC_ID,
        saleLineUnitPriceUsd: new Prisma.Decimal('50.00'),
      }),
    );
    // RF-06: the credited part leaves custody for DAMAGED, never AVAILABLE
    expect(stock.quants.get(`${PRODUCT}|${CUSTODY}||IN_CUSTODY`)).toBe('0');
    expect(stock.quants.get(`${PRODUCT}|${DAMAGED}||DAMAGED`)).toBe('2');
    expect(stock.pickings.at(-1)).toMatchObject({
      pickingNumber: 'BAJA-GAR-2026-000001',
      pickingType: 'INTERNAL_TRANSFER',
      warrantyClaimId: 1n,
      destLocationId: DAMAGED,
    });
    expect(stock.products.get(PRODUCT)).toMatchObject({
      inCustody: '0',
      damaged: '2',
    });

    // Idempotent retry with same creditNotePublicId does not emit a second NC
    const retryResolve = await resolve(
      WarrantyResolutionTypeEnum.CREDIT_NOTE,
      'Procede garantía: se emite nota de crédito',
      NC_ID,
    );
    expect(retryResolve.status).toBe('RESOLVED');
    expect(issueNc).toHaveBeenCalledTimes(1);

    // Different creditNotePublicId on already-resolved claim -> CONFLICT
    expect(
      (
        await extensionsOf(
          resolve(
            WarrantyResolutionTypeEnum.CREDIT_NOTE,
            'Segundo intento',
            '01950000-0000-7000-8000-000000000399',
          ),
        )
      ).code,
    ).toBe('CONFLICT');

    expect(
      audited.map((a) => [
        a.action,
        (a.newValues as { status?: string } | undefined)?.status ?? null,
      ]),
    ).toEqual([
      ['UPDATE', null],
      ['APPROVE', 'APPROVED'],
      ['UPDATE', 'RESOLVED'],
    ]);
    expect(audited[2].newValues).toMatchObject({
      creditNotePublicId: NC_ID,
      damagedPicking: 'BAJA-GAR-2026-000001',
    });
  });

  it('a resolution needs the verified technical cause and a confirmed sale', async () => {
    const { repo, issueNc, resolve } = setup();
    repo.seedClaim(makeClaim({ status: 'IN_CUSTODY' }));

    expect(
      await extensionsOf(
        resolve(WarrantyResolutionTypeEnum.CREDIT_NOTE, 'Sin evaluar', NC_ID),
      ),
    ).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'verifiedTechnicalCause' },
    });
    expect(
      await extensionsOf(resolve(WarrantyResolutionTypeEnum.REJECTED)),
    ).toMatchObject({ details: { field: 'verifiedTechnicalCause' } });

    // An annulled sale (GC-10) gets no decision, so no NC on top of the annulment's
    repo.seedClaim(
      makeClaim({ status: 'IN_CUSTODY', verifiedTechnicalCause: 'Falla' }),
    );
    repo.saleStatuses.set(10n, 'CANCELLED');
    expect(
      await extensionsOf(
        resolve(WarrantyResolutionTypeEnum.CREDIT_NOTE, 'Tarde', NC_ID),
      ),
    ).toMatchObject({ code: 'CONFLICT', details: { field: 'claimPublicId' } });
    expect(issueNc).not.toHaveBeenCalled();
    expect(repo.claims.get(CLAIM_ID)!.status).toBe('IN_CUSTODY');
  });

  it('rejects with REJECT audit + reason, hands the part back to the customer, and repeats idempotently', async () => {
    const { repo, stock, audited, receive, evaluate, resolve } = setup();
    repo.seedClaim(makeClaim());

    // Cannot be credited from UNDER_REVIEW (nor evaluated)
    expect(
      (
        await extensionsOf(
          resolve(WarrantyResolutionTypeEnum.CREDIT_NOTE, 'Sin pieza', NC_ID),
        )
      ).code,
    ).toBe('CONFLICT');
    expect(await extensionsOf(evaluate())).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'status' },
    });

    await receive();
    await evaluate();
    const rejected = await resolve(
      WarrantyResolutionTypeEnum.REJECTED,
      'Daño por instalación incorrecta',
    );
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.resolutionNotes).toBe('Daño por instalación incorrecta');
    expect(audited.at(-1)).toMatchObject({
      action: 'REJECT',
      reason: 'Daño por instalación incorrecta',
    });
    // RF-05: the part leaves custody to the customer's virtual location
    expect(stock.quants.get(`${PRODUCT}|${CUSTODY}||IN_CUSTODY`)).toBe('0');
    expect(stock.pickings.at(-1)).toMatchObject({
      pickingNumber: 'DEVCLI-GAR-2026-000001',
      pickingType: 'OUTGOING_WARRANTY',
      warrantyClaimId: 1n,
      destLocationId: 951n,
    });
    const pickings = stock.pickings.length;

    // Same decision again: the claim, nothing moves; another decision: CONFLICT
    const again = await resolve(
      WarrantyResolutionTypeEnum.REJECTED,
      'Daño por instalación incorrecta',
    );
    expect(again.status).toBe('REJECTED');
    expect(stock.pickings).toHaveLength(pickings);
    expect(
      (
        await extensionsOf(
          resolve(WarrantyResolutionTypeEnum.REJECTED, 'Otro fundamento'),
        )
      ).code,
    ).toBe('CONFLICT');
  });

  it('a claim whose part never fully arrived is rejected from UNDER_REVIEW, the units that did arrive back to the customer', async () => {
    const { repo, stock, audited, receive, resolve } = setup();
    repo.seedClaim(makeClaim());
    // 1 of the 2 claimed units arrived
    expect((await receive(PICKING_ID, '1')).status).toBe('UNDER_REVIEW');

    // No evaluation is possible without the part; only a rejection closes the claim
    expect(
      await extensionsOf(
        resolve(WarrantyResolutionTypeEnum.REPLACEMENT, 'Sin pieza'),
      ),
    ).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'verifiedTechnicalCause' },
    });
    const rejected = await resolve(
      WarrantyResolutionTypeEnum.REJECTED,
      'El cliente no entregó la pieza completa',
    );
    expect(rejected).toMatchObject({
      status: 'REJECTED',
      resolutionType: 'REJECTED',
      verifiedTechnicalCause: null,
    });
    expect(rejected.resolvedAt).toEqual(new Date('2026-12-12T15:00:00Z'));
    expect(stock.quants.get(`${PRODUCT}|${CUSTODY}||IN_CUSTODY`)).toBe('0');
    expect(stock.pickings.at(-1)).toMatchObject({
      pickingNumber: 'DEVCLI-GAR-2026-000001',
      pickingType: 'OUTGOING_WARRANTY',
      destLocationId: 951n,
    });
    expect(audited.at(-1)).toMatchObject({
      action: 'REJECT',
      oldValues: { status: 'UNDER_REVIEW' },
      newValues: { withoutCustody: true },
      reason: 'El cliente no entregó la pieza completa',
    });
    // Closed: no more receipts for it
    expect((await extensionsOf(receive(PICKING_ID_2))).code).toBe('CONFLICT');

    // Nothing arrived at all: rejected, nothing moves
    const none = setup();
    none.repo.seedClaim(makeClaim());
    const pickings = none.stock.pickings.length;
    expect(
      (
        await none.resolve(
          WarrantyResolutionTypeEnum.REJECTED,
          'El cliente desistió del reclamo',
        )
      ).status,
    ).toBe('REJECTED');
    expect(none.stock.pickings).toHaveLength(pickings);
  });

  it('REPLACEMENT hands a new unit out of free AVAILABLE stock at cost and scraps the part; without stock it is CONFLICT', async () => {
    const { repo, stock, receive, evaluate, resolve } = setup();
    repo.seedClaim(makeClaim());
    await receive();
    await evaluate();

    // 5 on hand, 1 reserved: 4 free; the claim needs 2
    const resolved = await resolve(
      WarrantyResolutionTypeEnum.REPLACEMENT,
      'Se entrega pieza nueva',
    );
    expect(resolved).toMatchObject({
      status: 'RESOLVED',
      resolutionType: 'REPLACEMENT',
    });
    expect(stock.sellable[0]).toMatchObject({
      qtyOnHand: '3',
      qtyReserved: '1',
    });
    const out = stock.pickings.find((p) =>
      p.pickingNumber.startsWith('REEMP-'),
    )!;
    expect(out).toMatchObject({
      pickingType: 'OUTGOING_WARRANTY',
      warrantyClaimId: 1n,
      sourceLocationId: SHELF,
      destLocationId: 951n,
    });
    expect(out.moves[0]).toMatchObject({
      doneQty: '2.000',
      unitCostUsd: '25.00',
    });
    expect(stock.quants.get(`${PRODUCT}|${DAMAGED}||DAMAGED`)).toBe('2');

    // Same input repeated: the claim, no second replacement
    await resolve(
      WarrantyResolutionTypeEnum.REPLACEMENT,
      'Se entrega pieza nueva',
    );
    expect(
      stock.pickings.filter((p) => p.pickingNumber.startsWith('REEMP-')),
    ).toHaveLength(1);

    // A claim of 5 units with only 4 free: CONFLICT, nothing kept
    const other = setup();
    other.repo.seedClaim(makeClaim({ claimedQty: new Prisma.Decimal('5') }));
    await other.receive();
    await other.evaluate();
    expect(
      await extensionsOf(
        other.resolve(WarrantyResolutionTypeEnum.REPLACEMENT, 'Sin stock'),
      ),
    ).toMatchObject({ code: 'CONFLICT', details: { field: 'resolutionType' } });
    expect(other.repo.claims.get(CLAIM_ID)!.status).toBe('IN_CUSTODY');
    expect(other.stock.sellable[0].qtyOnHand).toBe('5');
    expect(other.stock.quants.get(`${PRODUCT}|${CUSTODY}||IN_CUSTODY`)).toBe(
      '5',
    );
  });

  it('receives partially: the claim waits UNDER_REVIEW until every unit is back, never more than pending', async () => {
    const { repo, receive } = setup();
    repo.seedClaim(makeClaim());

    expect((await receive(PICKING_ID, '1')).status).toBe('UNDER_REVIEW');
    expect(await extensionsOf(receive(PICKING_ID_2, '1.5'))).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'qty' },
    });
    expect(await extensionsOf(receive(PICKING_ID_2, '0'))).toMatchObject({
      code: 'VAL-001',
      details: { field: 'qty' },
    });
    // Default: what is pending (1)
    expect((await receive(PICKING_ID_2)).status).toBe('IN_CUSTODY');
    expect(repo.returned.get(1n)!.toString()).toBe('2');
    // A third receipt on a claim already in custody: CONFLICT
    expect(
      (await extensionsOf(receive('01950000-0000-7000-8000-000000000203')))
        .code,
    ).toBe('CONFLICT');
  });

  it('catches up with units received through receiveReturn (SE-07)', async () => {
    const { repo, receiveReturnInTx, syncClaimCustody, receive } = setup();
    repo.seedClaim(makeClaim());
    // receiveReturn made picking PICKING_ID with every unit, but (data from before SC-02 synced it)
    // the claim stayed UNDER_REVIEW.
    repo.pickings.set(PICKING_ID, {
      id: 40n,
      pickingType: 'INCOMING_RETURN',
      warrantyClaimId: 1n,
    });
    repo.returned.set(1n, new Prisma.Decimal(2));

    expect((await receive(PICKING_ID)).status).toBe('IN_CUSTODY');
    expect(receiveReturnInTx).not.toHaveBeenCalled();
    expect(syncClaimCustody).toHaveBeenCalledWith(
      expect.anything(),
      CLAIM_ID,
      ACTOR,
    );

    // With a new id and nothing pending it does not create a picking either
    const other = setup();
    other.repo.seedClaim(makeClaim());
    other.repo.returned.set(1n, new Prisma.Decimal(2));
    expect((await other.receive(PICKING_ID_2)).status).toBe('IN_CUSTODY');
    expect(other.receiveReturnInTx).not.toHaveBeenCalled();

    // A picking of another claim or type is a CONFLICT
    repo.pickings.set(PICKING_ID_2, {
      id: 41n,
      pickingType: 'INCOMING_PURCHASE',
      warrantyClaimId: null,
    });
    expect(await extensionsOf(receive(PICKING_ID_2))).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'pickingPublicId' },
    });
  });

  it('a failure while issuing the credit note keeps nothing: the claim stays IN_CUSTODY, the part in custody', async () => {
    const { repo, stock, service, issueNc } = setup();
    repo.seedClaim(makeClaim());
    await service.receiveWarrantyItem(
      {
        claimPublicId: CLAIM_ID,
        pickingPublicId: PICKING_ID,
        destLocationId: CUSTODY,
      },
      ACTOR,
    );
    await service.evaluateWarrantyClaim(
      { claimPublicId: CLAIM_ID, verifiedTechnicalCause: 'Falla' },
      ACTOR,
    );
    issueNc.mockRejectedValueOnce(new Error('DB failure mid-flight'));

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

    expect(repo.claims.get(CLAIM_ID)!.status).toBe('IN_CUSTODY');
    expect(stock.quants.get(`${PRODUCT}|${CUSTODY}||IN_CUSTODY`)).toBe('2');
  });

  it('without a DAMAGED location in the warehouse the credited part cannot be written off: CONFLICT', async () => {
    const { repo, stock, issueNc, receive, evaluate, resolve } = setup();
    stock.locations = stock.locations.filter((l) => l.id !== DAMAGED);
    repo.seedClaim(makeClaim());
    await receive();
    await evaluate();
    expect(
      await extensionsOf(
        resolve(WarrantyResolutionTypeEnum.CREDIT_NOTE, 'NC', NC_ID),
      ),
    ).toMatchObject({ code: 'CONFLICT', details: { field: 'resolutionType' } });
    expect(repo.claims.get(CLAIM_ID)!.status).toBe('IN_CUSTODY');
    expect(issueNc).toHaveBeenCalledTimes(1);
  });
});
