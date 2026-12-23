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
});
