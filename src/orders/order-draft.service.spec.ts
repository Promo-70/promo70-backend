import { GraphQLError } from 'graphql';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PricingService } from '../pricing/pricing.service.js';
import type { RateService } from '../pricing/rate.service.js';
import type { QuoteCaller } from '../sales/quotes.service.js';
import type { StockService } from '../stock/stock.service.js';
import { OrderDraftService } from './order-draft.service.js';
import { FakeOrdersRepository } from './testing/fake-orders.repository.js';

const code = (e: unknown) => (e as GraphQLError).extensions?.code;
const CAR = '0190b3a0-0000-7000-8000-0000000000c1';
const EFFECTIVE = new Date('2026-12-22T04:00:00Z');
const REGISTERED = new Date('2026-12-21T21:00:00Z');

function setup() {
  const repo = new FakeOrdersRepository();
  repo.products = [
    // 8 on sellable shelves, 3 of them reserved: 5 free.
    {
      id: 100n,
      internalSku: 'FIL-100',
      name: 'Filtro de aceite',
      qtyAvailable: '8',
      qtyReserved: '3',
      isActive: true,
    },
    // More reserved than available (stale counter): never below 0.
    {
      id: 101n,
      internalSku: 'BUJ-101',
      name: 'Bujía',
      qtyAvailable: '1',
      qtyReserved: '2',
      isActive: true,
    },
    {
      id: 102n,
      internalSku: 'OLD-102',
      name: 'Descontinuado',
      qtyAvailable: '9',
      qtyReserved: '0',
      isActive: false,
    },
    {
      id: 103n,
      internalSku: 'NOP-103',
      name: 'Sin precio',
      qtyAvailable: '9',
      qtyReserved: '0',
      isActive: true,
    },
  ];
  const prices = new Map([
    [100n, '12.50'],
    [101n, '3.00'],
    [102n, '1.00'],
  ]);
  const pricing = {
    priceForCustomer: vi.fn((_partner: bigint, productId: bigint) => {
      const usd = prices.get(productId);
      return Promise.resolve(
        usd
          ? {
              usd: new Prisma.Decimal(usd),
              priceListId: null,
              priceListRuleId: null,
              // Product 101 pays IVA 16 %; the others are exempt.
              tax: productId === 101n ? { id: 7n, pct: '16.00' } : null,
            }
          : null,
      );
    }),
  };
  const rates = {
    current: vi.fn(() =>
      Promise.resolve({
        id: 3n,
        rateValue: new Prisma.Decimal('100.5'),
        effectiveDate: EFFECTIVE,
        createdAt: REGISTERED,
      }),
    ),
  };
  const stock = {
    searchByVehicle: vi.fn(() =>
      Promise.resolve({
        __typename: 'ProductSearchResult',
        total: 3,
        items: [{ id: 1n }, { id: 2n }, { id: 3n }],
        emptyMessage: null,
      }),
    ),
  };
  const service = new OrderDraftService(
    repo,
    pricing as unknown as PricingService,
    rates as unknown as RateService,
    stock as unknown as StockService,
  );
  const caller = (partnerId: bigint | null): QuoteCaller => ({
    actor: { userId: 1n, traceId: 't' },
    partnerId,
    can: () => false,
  });
  return { service, repo, pricing, rates, stock, caller };
}

describe('OrderDraftService.draft', () => {
  it('shows free sellable units, prices in both currencies and the rate with its date', async () => {
    const { service, caller, pricing, rates } = setup();
    const draft = await service.draft(caller(10n), [
      { productId: 100n, qty: '2' },
      { productId: 101n, qty: '1' },
    ]);
    expect(draft.lines).toEqual([
      {
        productId: 100n,
        internalSku: 'FIL-100',
        name: 'Filtro de aceite',
        qty: '2',
        availableQty: '5',
        inStock: true,
        unitPriceUsd: '12.50',
        unitPriceVes: '1256.25',
        subtotalUsd: '25.00',
        subtotalVes: '2512.50',
        taxPct: '0.00',
        taxAmountUsd: '0.00',
        taxAmountVes: '0.00',
      },
      expect.objectContaining({
        productId: 101n,
        availableQty: '0',
        inStock: false,
        unitPriceVes: '301.50',
        taxPct: '16.00',
        taxAmountUsd: '0.48',
        taxAmountVes: '48.24',
      }),
    ]);
    expect(draft).toMatchObject({
      omittedProductIds: [],
      subtotalUsd: '28.00',
      // The tax is added on top of the price: 3.00 × 16 % = 0.48.
      taxTotalUsd: '0.48',
      taxTotalVes: '48.24',
      totalUsd: '28.48',
      totalVes: '2862.24',
      rate: {
        value: '100.5',
        effectiveDate: EFFECTIVE,
        registeredAt: REGISTERED,
      },
    });
    // One rate for the whole summary, priced for the caller.
    expect(rates.current).toHaveBeenCalledTimes(1);
    expect(pricing.priceForCustomer).toHaveBeenCalledWith(
      10n,
      100n,
      expect.anything(),
      expect.any(Date),
    );
  });

  it('leaves out inactive and unpriced products and lists them', async () => {
    const { service, caller } = setup();
    const draft = await service.draft(caller(10n), [
      { productId: 102n, qty: '1' },
      { productId: 100n, qty: '1' },
      { productId: 103n, qty: '1' },
      { productId: 999n, qty: '1' },
    ]);
    expect(draft.lines.map((l) => l.productId)).toEqual([100n]);
    expect(draft.omittedProductIds).toEqual([102n, 103n, 999n]);
    expect(draft.totalUsd).toBe('12.50');
  });

  it('validates the lines and needs a partner record', async () => {
    const { service, caller } = setup();
    await expectValidationError(
      service.draft(caller(10n), []),
      'lines',
      'REQUIRED',
    );
    await expectValidationError(
      service.draft(caller(10n), [{ productId: 100n, qty: '0' }]),
      'lines.0.qty',
      'INVALID',
    );
    expect(
      code(
        await service
          .draft(caller(null), [{ productId: 100n, qty: '1' }])
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
  });
});

describe('OrderDraftService.history', () => {
  it("returns only the caller's purchases, and nothing without a partner", async () => {
    const { service, repo, caller } = setup();
    const row = {
      productId: 100n,
      internalSku: 'FIL-100',
      name: 'Filtro de aceite',
      timesPurchased: 2,
      totalQty: '5',
      lastQty: '3',
      lastPurchasedAt: new Date(),
    };
    repo.history = [
      { ...row, customerId: 10n },
      { ...row, productId: 101n, customerId: 11n },
    ];
    expect(await service.history(caller(10n))).toEqual([row]);
    expect(await service.history(caller(null))).toEqual([]);
  });
});

describe('OrderDraftService.vehicleParts', () => {
  const car = {
    partnerId: 10n,
    isActive: true,
    carId: 50n,
    brandId: 1n,
    modelId: 2n,
    yearFrom: 2015,
  };

  it("searches with the saved vehicle's car and pages the items", async () => {
    const { service, repo, stock, caller } = setup();
    repo.cars.set(CAR, car);
    const result = await service.vehicleParts(caller(10n), {
      clientCarPublicId: CAR,
      categoryId: 7n,
      skip: 1,
      take: 1,
    });
    expect(stock.searchByVehicle).toHaveBeenCalledWith({
      brandId: 1n,
      modelId: 2n,
      year: 2015,
      carId: 50n,
      categoryId: 7n,
      determinantValue: undefined,
    });
    expect(result).toMatchObject({ total: 3, items: [{ id: 2n }] });
  });

  it("answers NOT_FOUND for someone else's, inactive or unknown vehicle", async () => {
    const { service, repo, stock, caller } = setup();
    repo.cars.set(CAR, car);
    for (const [who, id] of [
      [11n, CAR],
      [10n, '0190b3a0-0000-7000-8000-0000000000c9'],
    ] as const) {
      expect(
        code(
          await service
            .vehicleParts(caller(who), { clientCarPublicId: id })
            .catch((e) => e),
        ),
      ).toBe('NOT_FOUND');
    }
    repo.cars.set(CAR, { ...car, isActive: false });
    expect(
      code(
        await service
          .vehicleParts(caller(10n), { clientCarPublicId: CAR })
          .catch((e) => e),
      ),
    ).toBe('NOT_FOUND');
    expect(stock.searchByVehicle).not.toHaveBeenCalled();
  });
});
