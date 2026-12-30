import { GraphQLError } from 'graphql';
import type { AuditRecorder } from '../common/audit.js';
import type { CreditService } from '../credit/credit.service.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { FakeInventoryRepository } from '../inventory/testing/fake-inventory.repository.js';
import type { RateService } from '../pricing/rate.service.js';
import { CounterOrdersService } from './counter-orders.service.js';
import type { QuotesService } from './quotes.service.js';
import { lineAmounts, quoteTotals } from './sales.rules.js';
import { FakeCounterOrdersRepository } from './testing/fake-counter-orders.repository.js';
import { costingParameters } from '../inventory/testing/costing-parameters.js';

const ORDER = '0190b3a0-0000-7000-8000-0000000000b1';
const PAY = (n: number) => `0190b3a0-0000-7000-8000-0000000000c${n}`;
const SELLER = { userId: 5n, traceId: 't' };
const CASHIER = { userId: 6n, traceId: 't' };
const code = (e: unknown) => (e as GraphQLError).extensions?.code;
const details = (e: unknown) =>
  (e as GraphQLError).extensions?.details as Record<string, unknown>;

function setup(credit?: CreditService, taxPct = '0') {
  const repo = new FakeCounterOrdersRepository();
  const stock = new FakeInventoryRepository();
  // Product 100: 3 units at the POS warehouse (location 1) and 5 at another warehouse (location 9).
  stock.sellable = [
    {
      id: 1n,
      productId: 100n,
      locationId: 1n,
      lotId: null,
      qtyOnHand: '3',
      qtyReserved: '0',
    },
    {
      id: 2n,
      productId: 100n,
      locationId: 9n,
      lotId: null,
      qtyOnHand: '5',
      qtyReserved: '0',
    },
    {
      id: 3n,
      productId: 101n,
      locationId: 1n,
      lotId: null,
      qtyOnHand: '10',
      qtyReserved: '0',
    },
  ];
  const inventory = new InventoryService(stock, costingParameters());
  const transactions = {
    run: async <T>(fn: (tx: Tx) => Promise<T>) => {
      const sales = repo.snapshot();
      const quants = structuredClone(stock.sellable);
      const pickings = stock.pickings.length;
      try {
        return await fn({} as Tx);
      } catch (error) {
        repo.restore(sales);
        stock.sellable = quants;
        stock.pickings.length = pickings;
        throw error;
      }
    },
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  const rate = new Prisma.Decimal('100');
  const prices = new Map([
    [100n, '12.50'],
    [101n, '3.00'],
  ]);
  const quotes = {
    draft: vi.fn(
      (
        customerId: bigint,
        lines: Array<{ productId: bigint; qty: Prisma.Decimal }>,
      ) => {
        const priced = lines.map((l) => ({
          l,
          a: lineAmounts(
            new Prisma.Decimal(prices.get(l.productId)!),
            l.qty,
            rate,
            taxPct,
          ),
        }));
        const totals = quoteTotals(priced.map((p) => p.a));
        return Promise.resolve({
          sale: {
            customerId,
            currencyId: 1n,
            rateId: 3n,
            priceListId: null,
            exchangeRateVes: rate.toFixed(6),
            subtotalUsd: totals.subtotalUsd.toFixed(2),
            taxTotalUsd: totals.taxTotalUsd.toFixed(2),
            taxTotalVes: totals.taxTotalVes.toFixed(2),
            totalUsd: totals.totalUsd.toFixed(2),
            totalVes: totals.totalVes.toFixed(2),
            lines: priced.map(({ l, a }) => ({
              productId: l.productId,
              priceListRuleId: null,
              qty: l.qty.toFixed(3),
              unitPriceUsd: a.unitPriceUsd.toFixed(2),
              unitPriceVes: a.unitPriceVes.toFixed(2),
              subtotalUsd: a.subtotalUsd.toFixed(2),
              subtotalVes: a.subtotalVes.toFixed(2),
              taxId: Number(taxPct) > 0 ? 7n : null,
              taxPct: a.taxPct.toFixed(2),
              taxAmountUsd: a.taxAmountUsd.toFixed(2),
              taxAmountVes: a.taxAmountVes.toFixed(2),
            })),
          },
        });
      },
    ),
  } as unknown as QuotesService;
  const rates = {
    current: vi.fn(() => Promise.resolve({ id: 4n, rateValue: rate })),
  } as unknown as RateService;
  const service = new CounterOrdersService(
    repo,
    quotes,
    inventory,
    rates,
    transactions,
    audit,
    credit,
  );
  return { service, repo, stock, audit, rates, quotes };
}

/** A draft of 2 × product 100 (25.00 USD, 2500.00 VES at 100). */
async function draft(s: ReturnType<typeof setup>, qty = '2') {
  return s.service.create(
    {
      publicId: ORDER,
      customerId: 10n,
      posSessionId: 1n,
      lines: [{ productId: 100n, qty }],
    },
    SELLER,
  );
}

const pay = (
  n: number,
  paymentMethodId: bigint,
  amountOriginal: string,
  referenceNumber: string | null = null,
) => ({
  publicId: PAY(n),
  orderPublicId: ORDER,
  paymentMethodId,
  amountOriginal,
  referenceNumber,
});

describe('CounterOrdersService.create', () => {
  it('builds a draft on the open session with server prices, idempotent by publicId', async () => {
    const s = setup();
    const order = await draft(s);
    expect(order).toMatchObject({
      status: 'QUOTATION',
      channel: 'COUNTER',
      posSessionId: 1n,
      sellerId: 5n,
      orderNumber: 'V-000001',
      validUntil: null,
    });
    expect(order.totalUsd.toString()).toBe('25');
    expect((await draft(s)).id).toBe(order.id);
    expect(s.repo.sales).toHaveLength(1);
    // Same publicId, other lines: CONFLICT.
    expect(code(await draft(s, '1').catch((e) => e))).toBe('CONFLICT');
    // Nothing leaves stock while it is a draft.
    expect(s.stock.sellable[0].qtyReserved).toBe('0');
  });

  it('needs an open POS session', async () => {
    const s = setup();
    const closed = await s.service
      .create(
        {
          publicId: ORDER,
          customerId: 10n,
          posSessionId: 2n,
          lines: [{ productId: 100n, qty: '1' }],
        },
        SELLER,
      )
      .catch((e) => e);
    expect(code(closed)).toBe('CONFLICT');
    await expectValidationError(
      s.service.create(
        {
          publicId: ORDER,
          customerId: 10n,
          posSessionId: 99n,
          lines: [{ productId: 100n, qty: '1' }],
        },
        SELLER,
      ),
      'posSessionId',
      'INVALID',
    );
  });

  it('chooses a price list only with sales.priceList.override (from the resolver)', async () => {
    const s = setup();
    const input = {
      publicId: ORDER,
      customerId: 10n,
      posSessionId: 1n,
      lines: [{ productId: 100n, qty: '1' }],
      priceListId: 6n,
    };
    const denied = await s.service.create(input, SELLER).catch((e) => e);
    expect(code(denied)).toBe('FORBIDDEN');
    expect(s.quotes.draft).not.toHaveBeenCalled();
    expect(s.repo.sales).toHaveLength(0);

    await s.service.create(input, SELLER, true);
    expect(s.quotes.draft).toHaveBeenCalledWith(
      10n,
      expect.any(Array),
      expect.any(Date),
      6n,
    );
  });
});

describe('CounterOrdersService.registerPayment', () => {
  it('converts a VES payment with the rate of the day and keeps it VERIFIED by the cashier', async () => {
    const s = setup();
    await draft(s);
    const payment = await s.service.registerPayment(
      pay(1, 2n, '1500.00', 'PM-1'),
      CASHIER,
    );
    expect(payment).toMatchObject({
      status: 'VERIFIED',
      rateId: 4n,
      verifiedBy: 6n,
      posSessionId: 1n,
    });
    expect(payment.amountUsdEquivalent.toString()).toBe('15');
    expect(payment.exchangeRateVes.toString()).toBe('100');
    // Retry: same payment.
    expect(
      (await s.service.registerPayment(pay(1, 2n, '1500.00', 'PM-1'), CASHIER))
        .id,
    ).toBe(payment.id);
    expect(s.repo.paid).toHaveLength(1);
  });

  it('requires the reference for electronic payments and an active method', async () => {
    const s = setup();
    await draft(s);
    await expectValidationError(
      s.service.registerPayment(pay(1, 2n, '100.00'), CASHIER),
      'referenceNumber',
      'REQUIRED',
    );
    await expectValidationError(
      s.service.registerPayment(pay(1, 3n, '5.00'), CASHIER),
      'paymentMethodId',
      'INVALID',
    );
  });

  it('refuses payments above the total', async () => {
    const s = setup();
    await draft(s);
    await s.service.registerPayment(pay(1, 1n, '20.00'), CASHIER);
    const error = await s.service
      .registerPayment(pay(2, 1n, '5.01'), CASHIER)
      .catch((e) => e);
    expect(code(error)).toBe('VAL-001');
    expect(details(error)).toMatchObject({
      field: 'payments',
      totalUsd: '25.00',
      paidUsd: '25.01',
    });
    expect(s.repo.paid).toHaveLength(1);
  });
});

describe('CounterOrdersService.confirm', () => {
  it('confirms with exact mixed payments: one stock-out from the POS warehouse and the FC receipt', async () => {
    const s = setup();
    await draft(s);
    await s.service.registerPayment(pay(1, 1n, '10.00'), CASHIER);
    await s.service.registerPayment(pay(2, 2n, '1500.00', 'PM-1'), CASHIER);
    const sale = await s.service.confirm(ORDER, CASHIER);
    expect(sale).toMatchObject({
      status: 'CONFIRMED',
      fulfillmentStatus: 'DELIVERED',
      deliveredBy: 6n,
    });
    expect(sale.confirmedAt).toBeInstanceOf(Date);
    // Only the POS warehouse (location 1) gives units.
    expect(s.stock.sellable.map((q) => q.qtyOnHand)).toEqual(['1', '5', '10']);
    expect(s.stock.pickings).toHaveLength(1);
    expect(s.repo.invoiceRows).toEqual([
      expect.objectContaining({
        documentNumber: 'FC-000001',
        type: 'FC',
        partnerId: 10n,
        totalUsd: '25',
        lines: [expect.objectContaining({ productId: 100n, qty: '2.000' })],
      }),
    ]);
    expect(s.audit.record).toHaveBeenLastCalledWith(
      CASHIER,
      expect.objectContaining({ action: 'CONFIRM', entityPublicId: ORDER }),
      expect.anything(),
    );

    // Again: the same order, no second stock-out nor receipt.
    expect((await s.service.confirm(ORDER, CASHIER)).status).toBe('CONFIRMED');
    expect(s.stock.pickings).toHaveLength(1);
    expect(s.repo.invoiceRows).toHaveLength(1);
    // A confirmed order takes no more payments.
    expect(
      code(
        await s.service
          .registerPayment(pay(3, 1n, '1.00'), CASHIER)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
  });

  it('adds the product tax on top: the till collects it and the FC receipt keeps it per line', async () => {
    const s = setup(undefined, '16');
    const order = await draft(s);
    // 2 × 12.50 = 25.00, IVA 16 % = 4.00: the customer pays 29.00.
    expect(
      [order.subtotalUsd, order.taxTotalUsd, order.totalUsd].map(String),
    ).toEqual(['25', '4', '29']);
    await s.service.registerPayment(pay(1, 1n, '29.00'), CASHIER);
    await s.service.confirm(ORDER, CASHIER);
    expect(s.repo.invoiceRows).toEqual([
      expect.objectContaining({
        totalUsd: '29',
        lines: [
          expect.objectContaining({
            productId: 100n,
            subtotalUsd: '25.00',
            taxId: 7n,
            taxAmountUsd: '4.00',
            totalUsd: '29.00',
          }),
        ],
      }),
    ]);
  });

  it('does not confirm when the payments differ from the total; stock untouched', async () => {
    const s = setup();
    await draft(s);
    await s.service.registerPayment(pay(1, 1n, '24.99'), CASHIER);
    const error = await s.service.confirm(ORDER, CASHIER).catch((e) => e);
    expect(code(error)).toBe('VAL-001');
    expect(details(error)).toMatchObject({
      field: 'payments',
      totalUsd: '25.00',
      paidUsd: '24.99',
      pendingUsd: '0.01',
    });
    expect(s.repo.sales[0].status).toBe('QUOTATION');
    expect(s.stock.sellable[0].qtyOnHand).toBe('3');
    expect(s.stock.pickings).toHaveLength(0);
    expect(s.repo.invoiceRows).toHaveLength(0);
  });

  it('names the line without stock in the POS warehouse and keeps everything as it was', async () => {
    const s = setup();
    // 4 units: the POS warehouse has 3 (the other 5 are elsewhere).
    await draft(s, '4');
    await s.service.registerPayment(pay(1, 1n, '50.00'), CASHIER);
    const error = await s.service.confirm(ORDER, CASHIER).catch((e) => e);
    expect(code(error)).toBe('CONFLICT');
    expect(details(error)).toMatchObject({
      field: 'lines.0.qty',
      productId: '100',
    });
    expect(s.repo.sales[0].status).toBe('QUOTATION');
    expect(s.stock.sellable.map((q) => q.qtyReserved)).toEqual(['0', '0', '0']);
    expect(s.repo.invoiceRows).toHaveLength(0);
  });

  it('rolls everything back when the receipt fails halfway', async () => {
    const s = setup();
    await draft(s);
    await s.service.registerPayment(pay(1, 1n, '25.00'), CASHIER);
    vi.spyOn(s.repo, 'createInvoice').mockRejectedValueOnce(new Error('down'));
    await expect(s.service.confirm(ORDER, CASHIER)).rejects.toThrow('down');
    expect(s.repo.sales[0].status).toBe('QUOTATION');
    expect(s.stock.sellable[0].qtyOnHand).toBe('3');
    expect(s.stock.pickings).toHaveLength(0);
    // Then it confirms normally.
    expect((await s.service.confirm(ORDER, CASHIER)).status).toBe('CONFIRMED');
    expect(s.stock.pickings).toHaveLength(1);
  });

  it('refuses to confirm on a closed session', async () => {
    const s = setup();
    await draft(s);
    await s.service.registerPayment(pay(1, 1n, '25.00'), CASHIER);
    s.repo.sessions.get(1n)!.status = 'CLOSED_MATCHED';
    expect(code(await s.service.confirm(ORDER, CASHIER).catch((e) => e))).toBe(
      'CONFLICT',
    );
    expect(s.stock.pickings).toHaveLength(0);
  });

  it('answers NOT_FOUND for a sale that is not a counter sale', async () => {
    const s = setup();
    await draft(s);
    s.repo.sales[0].posSessionId = null;
    expect(code(await s.service.confirm(ORDER, CASHIER).catch((e) => e))).toBe(
      'NOT_FOUND',
    );
  });
});

describe('CounterOrdersService.confirm on credit (AF-01)', () => {
  function creditMock() {
    return {
      assertWithinLimit: vi.fn(
        (_customerId: bigint, totalUsd: Prisma.Decimal) =>
          Promise.resolve({
            dueDate: new Date('2027-01-07T00:00:00Z'),
            balanceDueUsd: new Prisma.Decimal(totalUsd).toFixed(2),
            creditOverrideReason: null,
          }),
      ),
      recordCreditRejection: vi.fn(),
    } as unknown as CreditService & {
      assertWithinLimit: ReturnType<typeof vi.fn>;
    };
  }

  it('finances only what was not paid at the till', async () => {
    const credit = creditMock();
    const s = setup(credit);
    await draft(s);
    await s.service.registerPayment(pay(1, 1n, '10.00'), CASHIER);
    const sale = await s.service.confirm(ORDER, CASHIER, { isCredit: true });
    expect(sale.status).toBe('CONFIRMED');
    expect(credit.assertWithinLimit).toHaveBeenCalledTimes(1);
    const financed = credit.assertWithinLimit.mock
      .calls[0][1] as Prisma.Decimal;
    expect(new Prisma.Decimal(financed).toFixed(2)).toBe('15.00');
  });

  it('refuses credit for an order already paid in full', async () => {
    const credit = creditMock();
    const s = setup(credit);
    await draft(s);
    await s.service.registerPayment(pay(1, 1n, '25.00'), CASHIER);
    const error = await s.service
      .confirm(ORDER, CASHIER, { isCredit: true })
      .catch((e) => e);
    expect(code(error)).toBe('VAL-001');
    expect(details(error)).toMatchObject({
      field: 'isCredit',
      reason: 'INVALID',
    });
    expect(credit.assertWithinLimit).not.toHaveBeenCalled();
    expect(s.repo.sales[0].status).toBe('QUOTATION');
  });
});
