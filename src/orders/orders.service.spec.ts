import { GraphQLError } from 'graphql';
import type { AuditRecorder } from '../common/audit.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { FakeInventoryRepository } from '../inventory/testing/fake-inventory.repository.js';
import type { RateService } from '../pricing/rate.service.js';
import type { QuoteCaller, QuotesService } from '../sales/quotes.service.js';
import { lineAmounts } from '../sales/sales.rules.js';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import { OrdersService } from './orders.service.js';
import { ReservationsService } from './reservations.service.js';
import { FakeOrdersRepository } from './testing/fake-orders.repository.js';

const ID1 = '0190b3a0-0000-7000-8000-000000000001';
const ID2 = '0190b3a0-0000-7000-8000-000000000002';
const PAY1 = '0190b3a0-0000-7000-8000-0000000000a1';
const RECEIPT = 'https://files.example.test/receipt.jpg';
const code = (e: unknown) => (e as GraphQLError).extensions?.code;
const field = (e: unknown) =>
  ((e as GraphQLError).extensions?.details as { field?: string })?.field;

function setup() {
  const repo = new FakeOrdersRepository();
  const stock = new FakeInventoryRepository();
  // Product 100: 5 units at location 1 and 2 at location 9. Product 101: 1 unit.
  stock.sellable = [
    {
      id: 1n,
      productId: 100n,
      locationId: 1n,
      lotId: null,
      qtyOnHand: '5',
      qtyReserved: '0',
    },
    {
      id: 2n,
      productId: 100n,
      locationId: 9n,
      lotId: 70n,
      qtyOnHand: '2',
      qtyReserved: '0',
    },
    {
      id: 3n,
      productId: 101n,
      locationId: 1n,
      lotId: null,
      qtyOnHand: '1',
      qtyReserved: '0',
    },
  ];
  const inventory = new InventoryService(stock);
  const parameters = {
    get: vi.fn(() => Promise.resolve(60)),
  } as unknown as SystemParameterService;
  // Rolls the fakes back when the operation fails, like a database transaction.
  const transactions = {
    run: async <T>(fn: (tx: Tx) => Promise<T>) => {
      const orders = repo.snapshot();
      const quants = structuredClone(stock.sellable);
      const pickings = stock.pickings.length;
      try {
        return await fn({} as Tx);
      } catch (error) {
        repo.restore(orders);
        stock.sellable = quants;
        stock.pickings.length = pickings;
        throw error;
      }
    },
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  const reservations = new ReservationsService(
    repo,
    inventory,
    parameters,
    transactions,
    audit,
  );
  const prices = new Map([
    [100n, '12.50'],
    [101n, '3.00'],
  ]);
  const rate = new Prisma.Decimal('100');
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
          ),
        }));
        const total = priced.reduce(
          (s, p) => s.plus(p.a.subtotalUsd),
          new Prisma.Decimal(0),
        );
        return Promise.resolve({
          sale: {
            customerId,
            currencyId: 1n,
            rateId: 3n,
            priceListId: null,
            exchangeRateVes: rate.toFixed(6),
            subtotalUsd: total.toFixed(2),
            totalUsd: total.toFixed(2),
            totalVes: total.mul(rate).toFixed(2),
            lines: priced.map(({ l, a }) => ({
              productId: l.productId,
              priceListRuleId: null,
              qty: l.qty.toFixed(3),
              unitPriceUsd: a.unitPriceUsd.toFixed(2),
              unitPriceVes: a.unitPriceVes.toFixed(2),
              subtotalUsd: a.subtotalUsd.toFixed(2),
              subtotalVes: a.subtotalVes.toFixed(2),
            })),
          },
        });
      },
    ),
    mayConvert: (sale: { customerId: bigint }, caller: QuoteCaller) =>
      sale.customerId === caller.partnerId || caller.can('sales.quote.create'),
  } as unknown as QuotesService;
  const rates = {
    current: vi.fn(() => Promise.resolve({ id: 3n, rateValue: rate })),
  } as unknown as RateService;
  const service = new OrdersService(
    repo,
    quotes,
    reservations,
    rates,
    transactions,
    audit,
  );
  const customer: QuoteCaller = {
    actor: { userId: 1n, traceId: 't' },
    partnerId: 10n,
    can: () => false,
  };
  const other: QuoteCaller = {
    actor: { userId: 2n, traceId: 't' },
    partnerId: 11n,
    can: () => false,
  };
  const staff: QuoteCaller = {
    actor: { userId: 3n, traceId: 't' },
    partnerId: 12n,
    can: () => true,
  };
  const reserved = () => stock.sellable.map((q) => q.qtyReserved);
  return {
    service,
    reservations,
    repo,
    stock,
    audit,
    customer,
    other,
    staff,
    reserved,
  };
}

const line = (productId: bigint, qty: string) => ({ productId, qty });

describe('OrdersService.place', () => {
  it('registers the order with frozen prices and reserves its units across locations', async () => {
    const { service, repo, customer, reserved } = setup();
    const before = Date.now();
    const order = await service.place(
      { publicId: ID1, lines: [line(100n, '6'), line(101n, '1')] },
      customer,
    );
    expect(order).toMatchObject({
      publicId: ID1,
      status: 'CONFIRMED',
      fulfillmentStatus: 'RECEIVED',
      deliveryType: 'PICKUP',
      channel: 'WEB',
      customerId: 10n,
      orderNumber: 'V-000001',
    });
    expect(order.totalUsd.toString()).toBe('78');
    expect(reserved()).toEqual(['5', '1', '1']);
    expect(
      repo.reservations.map((r) => [
        r.productId,
        r.locationId,
        r.qty,
        r.status,
      ]),
    ).toEqual([
      [100n, 1n, '5.000', 'ACTIVE'],
      [100n, 9n, '1.000', 'ACTIVE'],
      [101n, 1n, '1.000', 'ACTIVE'],
    ]);
    const expires = repo.reservations[0].expiresAt.getTime();
    expect(expires).toBeGreaterThanOrEqual(before + 60 * 60_000);
    expect(expires).toBeLessThan(Date.now() + 60 * 60_000 + 1000);
  });

  it('a retry returns the same order without reserving again; other lines are a CONFLICT', async () => {
    const { service, repo, customer, reserved } = setup();
    const first = await service.place(
      { publicId: ID1, lines: [line(100n, '2')] },
      customer,
    );
    const again = await service.place(
      { publicId: ID1, lines: [line(100n, '2')] },
      customer,
    );
    expect(again.id).toBe(first.id);
    expect(repo.sales).toHaveLength(1);
    expect(reserved()).toEqual(['2', '0', '0']);
    expect(
      code(
        await service
          .place({ publicId: ID1, lines: [line(100n, '3')] }, customer)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
  });

  it('a line above the sellable stock is refused naming the line, and nothing is registered', async () => {
    const { service, repo, customer, reserved } = setup();
    const error = await service
      .place({ publicId: ID1, lines: [line(100n, '8')] }, customer)
      .catch((e) => e);
    expect(code(error)).toBe('CONFLICT');
    expect(field(error)).toBe('lines.0.qty');
    expect(repo.sales).toEqual([]);
    expect(reserved()).toEqual(['0', '0', '0']);
  });

  it('a failing later line rolls back the units already reserved', async () => {
    const { service, repo, customer, reserved } = setup();
    const error = await service
      .place(
        { publicId: ID1, lines: [line(100n, '2'), line(101n, '5')] },
        customer,
      )
      .catch((e) => e);
    expect(field(error)).toBe('lines.1.qty');
    expect(reserved()).toEqual(['0', '0', '0']);
    expect(repo.reservations).toEqual([]);
    expect(repo.sales).toEqual([]);
  });

  it('a delivery needs address and authorized receiver', async () => {
    const { service, customer } = setup();
    await expectValidationError(
      service.place(
        {
          publicId: ID1,
          deliveryType: 'DELIVERY',
          authorizedReceiver: 'Ana',
          lines: [line(100n, '1')],
        },
        customer,
      ),
      'deliveryAddress',
      'REQUIRED',
    );
    const order = await service.place(
      {
        publicId: ID1,
        deliveryType: 'DELIVERY',
        deliveryAddress: 'Av. Bolívar 10',
        authorizedReceiver: 'Ana',
        lines: [line(100n, '1')],
      },
      customer,
    );
    expect(order).toMatchObject({
      deliveryType: 'DELIVERY',
      deliveryAddress: 'Av. Bolívar 10',
      authorizedReceiver: 'Ana',
    });
  });

  it('turns a quotation in force into the order and reserves it; expired asks to requote', async () => {
    const { service, repo, customer, other, reserved } = setup();
    repo.addQuote({
      publicId: ID1,
      customerId: 10n,
      lines: [{ id: 50n, productId: 100n, qty: '2.000' }],
    });
    expect(
      code(await service.place({ quotePublicId: ID1 }, other).catch((e) => e)),
    ).toBe('NOT_FOUND');
    const order = await service.place({ quotePublicId: ID1 }, customer);
    expect(order).toMatchObject({
      publicId: ID1,
      status: 'CONFIRMED',
      orderNumber: 'V-000001',
    });
    expect(reserved()).toEqual(['2', '0', '0']);
    expect((await service.place({ quotePublicId: ID1 }, customer)).id).toBe(
      order.id,
    );
    expect(reserved()).toEqual(['2', '0', '0']);

    repo.addQuote({
      publicId: ID2,
      customerId: 10n,
      validUntil: new Date(Date.now() - 1000),
      lines: [{ id: 51n, productId: 101n, qty: '1.000' }],
    });
    const error = (await service
      .place({ quotePublicId: ID2 }, customer)
      .catch((e) => e)) as GraphQLError;
    expect(error.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'validUntil', requote: true },
    });
    expect(repo.sales.find((s) => s.publicId === ID2)!.status).toBe(
      'QUOTATION',
    );
  });
});

describe('OrdersService.reportPayment', () => {
  const pay = (change = {}) => ({
    publicId: PAY1,
    orderPublicId: ID1,
    paymentMethodId: 2n,
    referenceNumber: '0001',
    amountOriginal: '2550.00',
    receiptImageUrl: RECEIPT,
    ...change,
  });

  it('records the payment REPORTED with the rate and USD equivalent; the order is not paid', async () => {
    const { service, repo, customer } = setup();
    await service.place({ publicId: ID1, lines: [line(100n, '2')] }, customer);
    const payment = await service.reportPayment(pay(), customer);
    expect(payment).toMatchObject({
      status: 'REPORTED',
      rateId: 3n,
      receiptImageUrl: RECEIPT,
      reportedBy: 1n,
    });
    expect(payment.amountUsdEquivalent.toString()).toBe('25.5');
    expect(repo.sales[0].status).toBe('CONFIRMED');
    expect((await service.reportPayment(pay(), customer)).id).toBe(payment.id);
    expect(repo.paid).toHaveLength(1);
    expect(
      code(
        await service
          .reportPayment(pay({ amountOriginal: '10' }), customer)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
  });

  it('needs the receipt and refuses inactive methods and orders of someone else', async () => {
    const { service, customer, other } = setup();
    await service.place({ publicId: ID1, lines: [line(100n, '2')] }, customer);
    await expectValidationError(
      service.reportPayment(pay({ receiptImageUrl: ' ' }), customer),
      'receiptImageUrl',
      'REQUIRED',
    );
    await expectValidationError(
      service.reportPayment(pay({ paymentMethodId: 3n }), customer),
      'paymentMethodId',
      'INVALID',
    );
    expect(
      code(await service.reportPayment(pay(), other).catch((e) => e)),
    ).toBe('NOT_FOUND');
  });

  it('refuses a payment once the reservation was released', async () => {
    const { service, reservations, repo, customer } = setup();
    const order = await service.place(
      { publicId: ID1, lines: [line(100n, '2')] },
      customer,
    );
    await reservations.release({} as Tx, order.id, 'EXPIRED', {
      userId: null,
      traceId: 't',
    });
    expect(repo.reservations[0].status).toBe('RELEASED');
    expect(
      code(await service.reportPayment(pay(), customer).catch((e) => e)),
    ).toBe('CONFLICT');
  });
});

describe('ReservationsService', () => {
  it('releases on a rejected payment, once', async () => {
    const { service, reservations, repo, customer, reserved } = setup();
    const order = await service.place(
      { publicId: ID1, lines: [line(100n, '6')] },
      customer,
    );
    expect(
      await reservations.release(
        {} as Tx,
        order.id,
        'PAYMENT_REJECTED',
        customer.actor,
      ),
    ).toBe(2);
    expect(reserved()).toEqual(['0', '0', '0']);
    expect(repo.reservations.map((r) => [r.status, r.releaseReason])).toEqual([
      ['RELEASED', 'PAYMENT_REJECTED'],
      ['RELEASED', 'PAYMENT_REJECTED'],
    ]);
    expect(
      await reservations.release(
        {} as Tx,
        order.id,
        'PAYMENT_REJECTED',
        customer.actor,
      ),
    ).toBe(0);
  });

  it('releases expired reservations without a verified payment, audited as the system', async () => {
    const { service, reservations, repo, audit, customer, reserved } = setup();
    await service.place({ publicId: ID1, lines: [line(100n, '2')] }, customer);
    const paid = await service.place(
      { publicId: ID2, lines: [line(101n, '1')] },
      customer,
    );
    repo.paid.push({ status: 'VERIFIED', saleIds: [paid.id] } as never);
    for (const r of repo.reservations)
      r.expiresAt = new Date(Date.now() - 1000);

    expect(await reservations.releaseExpired()).toBe(1);
    expect(
      repo.reservations.map((r) => [r.productId, r.status, r.releaseReason]),
    ).toEqual([
      [100n, 'RELEASED', 'EXPIRED'],
      [101n, 'ACTIVE', null],
    ]);
    expect(reserved()).toEqual(['0', '0', '1']);
    expect(audit.record).toHaveBeenLastCalledWith(
      expect.objectContaining({ userId: null }),
      expect.objectContaining({ reason: 'EXPIRED' }),
      {},
    );
    expect(await reservations.releaseExpired()).toBe(0);
  });

  it('does not release reservations still in time', async () => {
    const { service, reservations, customer, reserved } = setup();
    await service.place({ publicId: ID1, lines: [line(100n, '2')] }, customer);
    expect(await reservations.releaseExpired()).toBe(0);
    expect(reserved()).toEqual(['2', '0', '0']);
  });

  it('consumes the reservation into a single stock-out', async () => {
    const { service, reservations, repo, stock, staff, customer } = setup();
    const order = await service.place(
      { publicId: ID1, lines: [line(100n, '6'), line(101n, '1')] },
      customer,
    );
    const moveIds = await reservations.consume({} as Tx, order.id, staff.actor);
    expect(moveIds).toHaveLength(3);
    expect(stock.sellable.map((q) => [q.qtyOnHand, q.qtyReserved])).toEqual([
      ['0', '0'],
      ['1', '0'],
      ['0', '0'],
    ]);
    expect(stock.pickings).toHaveLength(1);
    expect(stock.pickings[0]).toMatchObject({
      pickingType: 'OUTGOING_SALE',
      saleId: order.id,
      createdBy: 3n,
    });
    expect(
      stock.pickings[0].moves.map((m) => [
        m.productId,
        m.sourceLocationId,
        m.doneQty,
      ]),
    ).toEqual([
      [100n, 1n, '5.000'],
      [100n, 9n, '1.000'],
      [101n, 1n, '1.000'],
    ]);
    expect(stock.pickings[0].moves[1].lines[0].lotId).toBe(70n);
    expect(repo.reservations.map((r) => [r.status, r.consumedMoveId])).toEqual(
      moveIds.map((id) => ['CONSUMED', id]),
    );
    expect(
      code(
        await reservations
          .consume({} as Tx, order.id, staff.actor)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
    expect(stock.pickings).toHaveLength(1);
  });
});

describe('OrdersService reads', () => {
  it('shows a customer their orders only; staff with orders.order.read see any', async () => {
    const { service, repo, customer, other, staff } = setup();
    await service.place({ publicId: ID1, lines: [line(100n, '1')] }, customer);
    repo.addQuote({ publicId: ID2, customerId: 10n, lines: [] });
    expect((await service.mine(customer)).map((s) => s.publicId)).toEqual([
      ID1,
    ]);
    expect(code(await service.find(ID1, other).catch((e) => e))).toBe(
      'NOT_FOUND',
    );
    expect(code(await service.find(ID2, customer).catch((e) => e))).toBe(
      'NOT_FOUND',
    );
    expect((await service.find(ID1, staff)).publicId).toBe(ID1);
    expect(await service.count(null)).toBe(1);
  });
});
