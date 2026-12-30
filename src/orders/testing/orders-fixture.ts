import type { GraphQLError } from 'graphql';
import { vi } from 'vitest';
import type { AuditRecorder } from '../../common/audit.js';
import type { TransactionService, Tx } from '../../common/transaction.js';
import { Prisma } from '../../generated/prisma/client.js';
import { InventoryService } from '../../inventory/inventory.service.js';
import { FakeInventoryRepository } from '../../inventory/testing/fake-inventory.repository.js';
import type { RateService } from '../../pricing/rate.service.js';
import type { QuoteCaller, QuotesService } from '../../sales/quotes.service.js';
import { lineAmounts } from '../../sales/sales.rules.js';
import type { SystemParameterService } from '../../system-parameters/system-parameters.service.js';
import { OrdersService } from '../orders.service.js';
import { ReservationsService } from '../reservations.service.js';
import { FakeOrdersRepository } from './fake-orders.repository.js';
import { costingParameters } from '../../inventory/testing/costing-parameters.js';

/** Orders service with in-memory fakes, shared by the orders specs. */

export const ID1 = '0190b3a0-0000-7000-8000-000000000001';
export const ID2 = '0190b3a0-0000-7000-8000-000000000002';
export const PAY1 = '0190b3a0-0000-7000-8000-0000000000a1';
export const RECEIPT = 'https://files.example.test/receipt.jpg';
export const code = (e: unknown) => (e as GraphQLError).extensions?.code;
export const field = (e: unknown) =>
  ((e as GraphQLError).extensions?.details as { field?: string })?.field;

export function setup() {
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
  const inventory = new InventoryService(stock, costingParameters());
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
            taxTotalUsd: '0.00',
            taxTotalVes: '0.00',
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
              taxId: null,
              taxPct: '0.00',
              taxAmountUsd: '0.00',
              taxAmountVes: '0.00',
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
    transactions,
    rates,
  };
}
