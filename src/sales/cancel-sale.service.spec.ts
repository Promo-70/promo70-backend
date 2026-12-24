import { vi } from 'vitest';
import type { AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma, type Sale } from '../generated/prisma/client.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { FakeInventoryRepository } from '../inventory/testing/fake-inventory.repository.js';
import { CancelSaleService } from './cancel-sale.service.js';
import { FakeCancelSaleRepository } from './testing/fake-cancel-sale.repository.js';
import { costingParameters } from '../inventory/testing/costing-parameters.js';

const SALE = '0190b3a0-0000-7000-8000-0000000000c1';
const NC = '0190b3a0-0000-7000-8000-0000000000d1';
const NC2 = '0190b3a0-0000-7000-8000-0000000000d2';
const BOSS = { userId: 9n, traceId: 't' };
const D = (v: string) => new Prisma.Decimal(v);
const code = (e: unknown) =>
  (e as { extensions?: { code?: string } }).extensions?.code;
const field = (e: unknown) =>
  (e as { extensions?: { details?: { field?: string } } }).extensions?.details
    ?.field;

function sale(over: Partial<Sale> = {}): Sale {
  return {
    id: 1n,
    publicId: SALE,
    orderNumber: 'V-000001',
    customerId: 10n,
    sellerId: null,
    posSessionId: 1n,
    channel: 'POS',
    status: 'CONFIRMED',
    isCreditSale: false,
    paymentTermId: null,
    currencyId: 1n,
    rateId: 3n,
    priceListId: null,
    exchangeRateVes: D('100'),
    subtotalUsd: D('25.00'),
    discountUsd: D('0'),
    taxTotalUsd: D('0'),
    totalUsd: D('25.00'),
    totalVes: D('2500.00'),
    balanceDueUsd: D('0'),
    validUntil: null,
    creditOverrideBy: null,
    creditOverrideReason: null,
    cancelledBy: null,
    cancelReason: null,
    cancelledAt: null,
    deliveryType: 'PICKUP',
    fulfillmentStatus: 'DELIVERED',
    deliveryAddress: null,
    authorizedReceiver: null,
    sentAt: null,
    sentBy: null,
    deliveredAt: new Date(),
    deliveredBy: 2n,
    dueDate: null,
    createdAt: new Date(),
    confirmedAt: new Date(),
    updatedAt: new Date(),
    ...over,
  } as Sale;
}

/** A counter sale of 2 × product 100 delivered from location 1 with its FC at rate 100. */
async function setup(over: Partial<Sale> = {}) {
  const repo = new FakeCancelSaleRepository();
  const stock = new FakeInventoryRepository();
  stock.sellable = [
    {
      id: 1n,
      productId: 100n,
      locationId: 1n,
      lotId: null,
      qtyOnHand: '5',
      qtyReserved: '0',
    },
  ];
  const inventory = new InventoryService(stock, costingParameters());
  repo.sales.push(sale(over));
  await stock.createPicking({} as Tx, {
    pickingNumber: 'OUT-V-000001',
    pickingType: 'OUTGOING_SALE',
    sourceLocationId: 1n,
    destLocationId: 50n,
    purchaseId: null,
    warrantyClaimId: null,
    saleId: 1n,
    reasonId: 1n,
    createdBy: 2n,
    moves: [
      {
        productId: 100n,
        sourceLocationId: 1n,
        destLocationId: 50n,
        expectedQty: '2.000',
        doneQty: '2.000',
        unitCostUsd: '4.00',
        purchaseLineId: null,
        saleLineId: 7n,
        lines: [
          {
            lotId: null,
            sourceLocationId: 1n,
            destLocationId: 50n,
            condition: 'AVAILABLE',
            qty: '2.000',
            scannedByCamera: false,
          },
        ],
      },
    ],
  });
  repo.invoices.push({
    id: 1n,
    publicId: '0190b3a0-0000-7000-8000-0000000000f1',
    type: 'FC',
    documentNumber: 'FC-000001',
    parentId: null,
    saleId: 1n,
    purchaseId: null,
    warrantyClaimId: null,
    partnerId: 10n,
    issueDate: new Date(),
    rateId: 3n,
    rate: D('100.000000'),
    totalUsd: D('25.00'),
    totalVes: D('2500.00'),
    createdAt: new Date(),
    lines: [
      {
        productId: 100n,
        qty: '2.000',
        unitPriceUsd: '12.50',
        subtotalUsd: '25.00',
        taxAmountUsd: '0.00',
        totalUsd: '25.00',
      },
    ],
  });
  repo.collected.set(1n, '25.00');
  const transactions = {
    run: async <T>(fn: (tx: Tx) => Promise<T>) => {
      const state = repo.snapshot();
      const quants = new Map(stock.quants);
      const sellable = structuredClone(stock.sellable);
      const pickings = stock.pickings.length;
      try {
        return await fn({} as Tx);
      } catch (error) {
        repo.restore(state);
        stock.quants = quants;
        stock.sellable = sellable;
        stock.pickings.length = pickings;
        throw error;
      }
    },
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  const service = new CancelSaleService(repo, inventory, transactions, audit);
  return { service, repo, stock, audit };
}

const input = (over: Record<string, string | null> = {}) => ({
  salePublicId: SALE,
  reason: 'Cliente devolvió la compra el mismo día',
  creditNotePublicId: NC,
  ...over,
});

describe('CancelSaleService', () => {
  it('annuls a confirmed sale: stock back, NC at the original rate, audited, history kept', async () => {
    const { service, repo, stock, audit } = await setup();
    const { sale: cancelled, creditNote } = await service.cancel(input(), BOSS);
    expect(cancelled).toMatchObject({
      status: 'CANCELLED',
      fulfillmentStatus: 'CANCELLED',
      cancelledBy: 9n,
      cancelReason: 'Cliente devolvió la compra el mismo día',
      orderNumber: 'V-000001',
    });
    expect(cancelled.totalUsd.toString()).toBe('25');
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);

    const back = stock.pickings.at(-1)!;
    expect(back).toMatchObject({
      pickingType: 'INCOMING_CANCELLATION',
      saleId: 1n,
      sourceLocationId: 50n,
      destLocationId: 1n,
    });
    expect(back.moves[0]).toMatchObject({
      reversesMoveId: 100n,
      doneQty: '2.000',
    });
    expect(stock.quants.get('100|1||AVAILABLE')).toBe('2');

    expect(creditNote).toMatchObject({
      type: 'NC',
      publicId: NC,
      parentId: 1n,
      rateId: 3n,
    });
    expect(creditNote!.rate.toString()).toBe('100');
    expect(creditNote!.totalUsd.toString()).toBe('25');
    expect(creditNote!.totalVes.toString()).toBe('2500');
    expect(repo.invoices.at(-1)!.lines).toHaveLength(1);

    expect(audit.record).toHaveBeenCalledWith(
      BOSS,
      expect.objectContaining({
        action: 'CANCEL',
        entityName: 'Sale',
        reason: 'Cliente devolvió la compra el mismo día',
        oldValues: expect.objectContaining({ status: 'CONFIRMED' }),
      }),
      expect.anything(),
    );
    expect(audit.record).toHaveBeenCalledWith(
      BOSS,
      expect.objectContaining({ action: 'CREATE', entityName: 'Invoice' }),
      expect.anything(),
    );
  });

  it('a reason and the credit note id are required', async () => {
    const { service, repo } = await setup();
    const noReason = await service
      .cancel(input({ reason: '  ' }), BOSS)
      .catch((e) => e);
    expect([code(noReason), field(noReason)]).toEqual(['VAL-001', 'reason']);
    const noId = await service
      .cancel(input({ creditNotePublicId: null }), BOSS)
      .catch((e) => e);
    expect([code(noId), field(noId)]).toEqual([
      'VAL-001',
      'creditNotePublicId',
    ]);
    expect(repo.sales[0].status).toBe('CONFIRMED');
  });

  it('repeating it returns the same sale and NC without a second return', async () => {
    const { service, repo, stock } = await setup();
    const first = await service.cancel(input(), BOSS);
    const again = await service.cancel(input(), BOSS);
    expect(again.sale.status).toBe('CANCELLED');
    expect(again.creditNote?.publicId).toBe(first.creditNote?.publicId);
    expect(repo.invoices.filter((i) => i.type === 'NC')).toHaveLength(1);
    expect(
      stock.pickings.filter((p) => p.pickingType === 'INCOMING_CANCELLATION'),
    ).toHaveLength(1);
    // Another annulment attempt with a new id gets the cancelled sale too, and no new NC.
    await service.cancel(input({ creditNotePublicId: NC2 }), BOSS);
    expect(repo.invoices.filter((i) => i.type === 'NC')).toHaveLength(1);
  });

  it('a quotation is not annulled here', async () => {
    const { service } = await setup({ status: 'QUOTATION' });
    expect(code(await service.cancel(input(), BOSS).catch((e) => e))).toBe(
      'CONFLICT',
    );
  });

  it('a failure half-way leaves the sale confirmed, without NC or stock movements', async () => {
    const { service, repo, stock, audit } = await setup();
    audit.record.mockImplementationOnce(() =>
      Promise.reject(new Error('audit down')),
    );
    await expect(service.cancel(input(), BOSS)).rejects.toThrow('audit down');
    expect(repo.sales[0].status).toBe('CONFIRMED');
    expect(repo.invoices.filter((i) => i.type === 'NC')).toHaveLength(0);
    expect(stock.pickings).toHaveLength(1);
    expect(stock.quants.size).toBe(0);
  });

  it('releases active reservations and writes off the balance of a credit sale', async () => {
    const { service, repo, stock } = await setup({
      isCreditSale: true,
      balanceDueUsd: D('15.00'),
      fulfillmentStatus: 'RECEIVED',
    });
    stock.pickings.length = 0; // nothing left stock yet
    stock.sellable[0].qtyReserved = '2';
    repo.reservations.push({
      id: 5n,
      saleId: 1n,
      productId: 100n,
      locationId: 1n,
      qty: '2',
      status: 'ACTIVE',
    });
    repo.collected.set(1n, '10.00');
    const { sale: cancelled, creditNote } = await service.cancel(input(), BOSS);
    expect(repo.reservations[0].status).toBe('RELEASED');
    expect(stock.sellable[0].qtyReserved).toBe('0');
    expect(cancelled.balanceDueUsd.toString()).toBe('0');
    expect(repo.balances.get(10n)?.toString()).toBe('-15');
    // Only what was collected is credited, at the original rate.
    expect(creditNote!.totalUsd.toString()).toBe('10');
    expect(creditNote!.totalVes.toString()).toBe('1000');
  });

  it('nothing collected: no NC', async () => {
    const { service, repo } = await setup();
    repo.collected.set(1n, '0');
    expect((await service.cancel(input(), BOSS)).creditNote).toBeNull();
  });
  it('a sale with an open warranty claim is not annulled (CONFLICT), and nothing moves', async () => {
    const { service, repo, stock } = await setup();
    for (const status of ['UNDER_REVIEW', 'IN_CUSTODY', 'APPROVED'] as const) {
      repo.saleClaims.set(1n, [
        {
          saleLineId: 7n,
          status,
          resolutionType: null,
          claimedQty: '1.000',
        },
      ]);
      const error = await service.cancel(input(), BOSS).catch((e) => e);
      expect([code(error), field(error)]).toEqual(['CONFLICT', 'salePublicId']);
    }
    expect(repo.sales[0].status).toBe('CONFIRMED');
    expect(stock.pickings).toHaveLength(1);
    expect(repo.invoices.filter((i) => i.type === 'NC')).toHaveLength(0);
  });

  it('after a credited warranty claim: units already back are not returned to AVAILABLE and the NC credits only the rest', async () => {
    const { service, repo, stock } = await setup();
    // Claim of 1 unit resolved with a warranty NC of 12.50 (SC-02); a rejected one does not count.
    repo.saleClaims.set(1n, [
      {
        saleLineId: 7n,
        status: 'RESOLVED',
        resolutionType: 'CREDIT_NOTE',
        claimedQty: '1.000',
      },
      {
        saleLineId: 7n,
        status: 'REJECTED',
        resolutionType: 'REJECTED',
        claimedQty: '1.000',
      },
    ]);
    const warranty = await service.issueWarrantyCreditNoteInTx({} as Tx, {
      saleId: 1n,
      salePublicId: SALE,
      warrantyClaimId: 77n,
      warrantyClaimPublicId: '0190b3a0-0000-7000-8000-0000000000e1',
      productId: 100n,
      claimedQty: D('1'),
      saleLineUnitPriceUsd: D('12.50'),
      creditNotePublicId: NC2,
      reason: 'Garantía',
      actor: BOSS,
      now: new Date(),
    });
    expect(warranty.totalUsd.toString()).toBe('12.5');

    // The warranty NC's id cannot be reused for the annulment
    const reused = await service
      .cancel(input({ creditNotePublicId: NC2 }), BOSS)
      .catch((e) => e);
    expect([code(reused), field(reused)]).toEqual([
      'CONFLICT',
      'creditNotePublicId',
    ]);

    const { creditNote } = await service.cancel(input(), BOSS);
    // 1 of the 2 dispatched units comes back to the shelf
    const back = stock.pickings.at(-1)!;
    expect(back.pickingType).toBe('INCOMING_CANCELLATION');
    expect(back.moves[0]).toMatchObject({ doneQty: '1.000' });
    expect(back.moves[0].lines).toEqual([
      expect.objectContaining({ qty: '1.000' }),
    ]);
    expect(stock.quants.get('100|1||AVAILABLE')).toBe('1');
    // Paid 25.00, 12.50 already credited: the annulment NC is 12.50, at the original rate
    expect(creditNote).toMatchObject({ publicId: NC, warrantyClaimId: null });
    expect(creditNote!.totalUsd.toString()).toBe('12.5');
    expect(creditNote!.totalVes.toString()).toBe('1250');

    // Repeating it returns the annulment NC, never the warranty one
    const again = await service.cancel(input(), BOSS);
    expect(again.creditNote?.publicId).toBe(NC);
  });

  it('a credited claim that covered the whole line returns nothing of it to stock', async () => {
    const { service, repo, stock } = await setup();
    repo.saleClaims.set(1n, [
      {
        saleLineId: 7n,
        status: 'RESOLVED',
        resolutionType: 'CREDIT_NOTE',
        claimedQty: '2.000',
      },
    ]);
    repo.collected.set(1n, '0');
    const { creditNote } = await service.cancel(input(), BOSS);
    expect(creditNote).toBeNull();
    expect(
      stock.pickings.filter((p) => p.pickingType === 'INCOMING_CANCELLATION'),
    ).toHaveLength(0);
    expect(stock.quants.size).toBe(0);
  });
});

describe('CancelSaleService.issueWarrantyCreditNoteInTx (SC-02)', () => {
  const CLAIM = '0190b3a0-0000-7000-8000-0000000000e1';
  const params = (over: Record<string, unknown> = {}) => ({
    saleId: 1n,
    salePublicId: SALE,
    warrantyClaimId: 77n,
    warrantyClaimPublicId: CLAIM,
    productId: 100n,
    claimedQty: D('1'),
    saleLineUnitPriceUsd: D('12.50'),
    creditNotePublicId: NC2,
    reason: 'Garantía aprobada',
    actor: BOSS,
    now: new Date('2026-12-20T15:00:00Z'),
    ...over,
  });

  it('credits the claimed qty at the FC line per unit, with its VAT, at the FC rate; audited; idempotent', async () => {
    const { service, repo, audit } = await setup();
    // FC line: 2 units, subtotal 25.00 (12.50 each), VAT 4.00 (2.00 each)
    repo.invoices[0].lines[0] = {
      ...repo.invoices[0].lines[0],
      taxAmountUsd: '4.00',
      totalUsd: '29.00',
    };
    const nc = await service.issueWarrantyCreditNoteInTx({} as Tx, params());
    expect(nc).toMatchObject({
      type: 'NC',
      publicId: NC2,
      parentId: 1n,
      rateId: 3n,
      warrantyClaimId: 77n,
      partnerId: 10n,
    });
    expect(nc.rate.toString()).toBe('100');
    expect(nc.totalUsd.toString()).toBe('14.5');
    expect(nc.totalVes.toString()).toBe('1450');
    expect(repo.invoices.at(-1)!.lines).toEqual([
      {
        productId: 100n,
        qty: '1.000',
        unitPriceUsd: '12.50',
        subtotalUsd: '12.50',
        taxAmountUsd: '2.00',
        totalUsd: '14.50',
      },
    ]);
    expect(audit.record).toHaveBeenCalledWith(
      BOSS,
      expect.objectContaining({
        action: 'CREATE',
        entityName: 'Invoice',
        reason: 'Garantía aprobada',
        newValues: expect.objectContaining({
          warrantyClaim: CLAIM,
          balanceReducedUsd: '0.00',
        }),
      }),
      expect.anything(),
    );

    // Same id for the same claim: the same NC; for another claim: CONFLICT
    const again = await service.issueWarrantyCreditNoteInTx({} as Tx, params());
    expect(again.id).toBe(nc.id);
    expect(repo.invoices.filter((i) => i.type === 'NC')).toHaveLength(1);
    const other = await service
      .issueWarrantyCreditNoteInTx({} as Tx, params({ warrantyClaimId: 78n }))
      .catch((e) => e);
    expect(code(other)).toBe('CONFLICT');
  });

  it('a cash sale leaves the balances alone', async () => {
    const { service, repo } = await setup();
    await service.issueWarrantyCreditNoteInTx({} as Tx, params());
    expect(repo.balances.get(10n)).toBeUndefined();
    expect(repo.sales[0].balanceDueUsd.toString()).toBe('0');
  });

  it('a credit sale lowers the sale balance due and the customer balance by min(NC, balance due)', async () => {
    const { service, repo } = await setup({
      isCreditSale: true,
      balanceDueUsd: D('20.00'),
    });
    await service.issueWarrantyCreditNoteInTx({} as Tx, params());
    expect(repo.sales[0].balanceDueUsd.toString()).toBe('7.5');
    expect(repo.balances.get(10n)?.toString()).toBe('-12.5');

    // Only 7.50 still owed: a second NC of 12.50 lowers the balances by 7.50
    await service.issueWarrantyCreditNoteInTx(
      {} as Tx,
      params({
        warrantyClaimId: 78n,
        creditNotePublicId: '0190b3a0-0000-7000-8000-0000000000d3',
      }),
    );
    expect(repo.sales[0].balanceDueUsd.toString()).toBe('0');
    expect(repo.balances.get(10n)?.toString()).toBe('-20');
  });

  it('several FC lines of the product: those at the sale line price; none of the product: CONFLICT', async () => {
    const { service, repo } = await setup();
    repo.invoices[0].lines.push({
      productId: 100n,
      qty: '1.000',
      unitPriceUsd: '10.00',
      subtotalUsd: '10.00',
      taxAmountUsd: '0.00',
      totalUsd: '10.00',
    });
    const nc = await service.issueWarrantyCreditNoteInTx(
      {} as Tx,
      params({ saleLineUnitPriceUsd: D('10.00') }),
    );
    expect(nc.totalUsd.toString()).toBe('10');

    const missing = await service
      .issueWarrantyCreditNoteInTx(
        {} as Tx,
        params({
          productId: 999n,
          creditNotePublicId: '0190b3a0-0000-7000-8000-0000000000d4',
        }),
      )
      .catch((e) => e);
    expect([code(missing), field(missing)]).toEqual([
      'CONFLICT',
      'claimPublicId',
    ]);
  });

  it('an annulled sale or one without FC gets no warranty NC (CONFLICT on claimPublicId)', async () => {
    const cancelled = await setup({ status: 'CANCELLED' });
    const annulled = await cancelled.service
      .issueWarrantyCreditNoteInTx({} as Tx, params())
      .catch((e) => e);
    expect([code(annulled), field(annulled)]).toEqual([
      'CONFLICT',
      'claimPublicId',
    ]);
    const noFc = await setup();
    noFc.repo.invoices.length = 0;
    const withoutFc = await noFc.service
      .issueWarrantyCreditNoteInTx({} as Tx, params())
      .catch((e) => e);
    expect([code(withoutFc), field(withoutFc)]).toEqual([
      'CONFLICT',
      'claimPublicId',
    ]);
  });
});
