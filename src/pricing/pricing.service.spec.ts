import type { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import type { ListRecord } from './pricing.rules.js';
import { PricingService } from './pricing.service.js';
import type { RateService } from './rate.service.js';
import { FakePricingRepository } from './testing/fake-pricing.repository.js';

const list = (id: bigint, over: Partial<ListRecord> = {}): ListRecord => ({
  id,
  defaultAdjustmentPct: '0',
  validFrom: null,
  validTo: null,
  isActive: true,
  ...over,
});

function setup() {
  const repo = new FakePricingRepository();
  let rate: { rateValue: Prisma.Decimal; effectiveDate: Date } | null = {
    rateValue: new Prisma.Decimal('40'),
    effectiveDate: new Date('2026-12-20T04:00:00Z'),
  };
  const rates = {
    current: vi.fn(() => Promise.resolve(rate)),
    at: vi.fn(() => Promise.resolve(rate)),
  };
  const service = new PricingService(repo, rates as unknown as RateService);
  // Product 7 in category 30, child of 20
  repo.products.set('p-7', { id: 7n, priceUsd: '100.00', categoryId: 30n });
  repo.parents.set(30n, 20n).set(20n, null);
  return { repo, rates, service, setRate: (r: typeof rate) => (rate = r) };
}

describe('PricingService.quote', () => {
  it('a visitor gets the product price in both currencies', async () => {
    const { service } = setup();
    await expect(service.quote('p-7', 1, null)).resolves.toMatchObject({
      usd: '100.00',
      ves: '4000.00',
      rateValue: '40.000000',
    });
  });

  it('a customer follows the list assigned to their partner, with volume rules', async () => {
    const { service, repo } = setup();
    repo.customers.set(5n, {
      assigned: list(1n),
      byCategory: list(2n, { defaultAdjustmentPct: '-50' }),
    });
    repo.rules.push({
      priceListId: 1n,
      productId: 7n,
      productCategoryId: null,
      minQty: '10',
      fixedPriceUsd: '85.00',
      adjustmentPct: null,
    });
    await expect(service.quote('p-7', 9, 5n)).resolves.toMatchObject({
      usd: '100.00',
    });
    await expect(service.quote('p-7', 10, 5n)).resolves.toMatchObject({
      usd: '85.00',
      ves: '3400.00',
    });
  });

  it('a customer without their own list uses the list of their category; a parent category rule applies', async () => {
    const { service, repo } = setup();
    repo.customers.set(5n, { assigned: null, byCategory: list(2n) });
    repo.rules.push({
      priceListId: 2n,
      productId: null,
      productCategoryId: 20n,
      minQty: '1',
      fixedPriceUsd: null,
      adjustmentPct: '-10',
    });
    await expect(service.quote('p-7', 1, 5n)).resolves.toMatchObject({
      usd: '90.00',
    });
  });

  it('an expired assigned list is ignored (falls back to the category list, else the product price)', async () => {
    const { service, repo } = setup();
    const expired = list(1n, {
      defaultAdjustmentPct: '-50',
      validTo: new Date('2020-01-01T00:00:00Z'),
    });
    repo.customers.set(5n, {
      assigned: expired,
      byCategory: list(2n, { defaultAdjustmentPct: '-20' }),
    });
    await expect(service.quote('p-7', 1, 5n)).resolves.toMatchObject({
      usd: '80.00',
    });
    repo.customers.set(5n, { assigned: expired, byCategory: null });
    await expect(service.quote('p-7', 1, 5n)).resolves.toMatchObject({
      usd: '100.00',
    });
  });

  it('a user who is not a customer gets the product price', async () => {
    const { service } = setup();
    await expect(service.quote('p-7', 1, 99n)).resolves.toMatchObject({
      usd: '100.00',
    });
  });

  it('price 0: quote required, no amounts', async () => {
    const { service, repo } = setup();
    repo.products.set('p-0', { id: 8n, priceUsd: '0.00', categoryId: 30n });
    await expect(service.quote('p-0', 1, null)).resolves.toMatchObject({
      usd: null,
      ves: null,
      quoteRequired: true,
    });
  });

  it('without a rate: USD only', async () => {
    const { service, setRate } = setup();
    setRate(null);
    await expect(service.quote('p-7', 1, null)).resolves.toMatchObject({
      usd: '100.00',
      ves: null,
      rateDate: null,
    });
  });

  it('a new rate shows on the next query (no cache)', async () => {
    const { service, setRate } = setup();
    await expect(service.quote('p-7', 1, null)).resolves.toMatchObject({
      ves: '4000.00',
    });
    setRate({
      rateValue: new Prisma.Decimal('41.5'),
      effectiveDate: new Date('2026-12-21T04:00:00Z'),
    });
    await expect(service.quote('p-7', 1, null)).resolves.toMatchObject({
      ves: '4150.00',
      rateValue: '41.500000',
    });
  });

  it('a quote for a date uses the rate in force at that date', async () => {
    const { service, rates } = setup();
    const date = new Date('2026-12-01T12:00:00Z');
    await service.quote('p-7', 1, null, date);
    expect(rates.at).toHaveBeenCalledWith(date);
    expect(rates.current).not.toHaveBeenCalled();
  });

  it('unknown or inactive product: NOT_FOUND; quantity 0: VAL-001', async () => {
    const { service } = setup();
    expect(
      (
        (await service
          .quote('nope', 1, null)
          .catch((e: unknown) => e)) as GraphQLError
      ).extensions.code,
    ).toBe('NOT_FOUND');
    expect(
      (
        (await service
          .quote('p-7', 0, null)
          .catch((e: unknown) => e)) as GraphQLError
      ).extensions,
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'quantity' },
    });
  });
});

describe('PricingService compatible lists and the list of a sale', () => {
  const NOW = new Date('2026-12-20T12:00:00Z');

  it('orders the compatible lists: assigned, category default, then allowed; skips repeats and lists not in force', async () => {
    const { repo, service } = setup();
    repo.customers.set(5n, {
      assigned: list(1n),
      byCategory: list(2n),
      allowed: [
        list(3n),
        list(1n),
        list(4n, { isActive: false }),
        list(5n, { validTo: new Date('2026-12-01T00:00:00Z') }),
        list(6n),
      ],
    });
    const lists = await service.compatibleLists(5n, NOW);
    expect(lists.map((l) => l.id)).toEqual([1n, 2n, 3n, 6n]);
  });

  it('defaults to the first allowed list when the customer has no assigned or category list', async () => {
    const { repo, service } = setup();
    repo.customers.set(5n, {
      assigned: list(1n, { isActive: false }),
      byCategory: null,
      allowed: [list(3n), list(6n)],
    });
    const { list: chosen, defaultList } = await service.customerPriceList(
      5n,
      NOW,
    );
    expect(chosen?.id).toBe(3n);
    expect(defaultList?.id).toBe(3n);
  });

  it('uses base prices when no list is compatible', async () => {
    const { repo, service } = setup();
    repo.customers.set(5n, { assigned: null, byCategory: null, allowed: [] });
    expect(await service.customerPriceList(5n, NOW)).toEqual({
      list: null,
      defaultList: null,
    });
    const price = await service.priceForCustomer(
      5n,
      7n,
      new Prisma.Decimal(1),
      NOW,
    );
    expect(price).toMatchObject({ priceListId: null, priceListRuleId: null });
    expect(price!.usd.toFixed(2)).toBe('100.00');
  });

  it('takes a requested compatible list and refuses any other one', async () => {
    const { repo, service } = setup();
    repo.customers.set(5n, {
      assigned: list(1n),
      byCategory: null,
      allowed: [list(3n, { defaultAdjustmentPct: '-20' })],
    });
    const { list: chosen, defaultList } = await service.customerPriceList(
      5n,
      NOW,
      3n,
    );
    expect([chosen?.id, defaultList?.id]).toEqual([3n, 1n]);
    const price = await service.priceWithList(
      chosen,
      7n,
      new Prisma.Decimal(1),
    );
    expect(price!.usd.toFixed(2)).toBe('80.00');
    expect(price!.priceListId).toBe(3n);

    const err = (await service
      .customerPriceList(5n, NOW, 9n)
      .catch((e: unknown) => e)) as GraphQLError;
    expect(err.extensions?.code).toBe('VAL-001');
    expect(err.extensions?.details).toMatchObject({ field: 'priceListId' });
  });

  it("passes on the product's active tax with the price, which stays before tax", async () => {
    const { service, repo } = setup();
    const exempt = await service.priceWithList(null, 7n, new Prisma.Decimal(1));
    expect(exempt!.tax).toBeNull();
    repo.products.set('p-7', {
      id: 7n,
      priceUsd: '100.00',
      categoryId: 30n,
      tax: { id: 2n, pct: '16.00' },
    });
    const taxed = await service.priceWithList(null, 7n, new Prisma.Decimal(1));
    expect(taxed!.usd.toFixed(2)).toBe('100.00');
    expect(taxed!.tax).toEqual({ id: 2n, pct: '16.00' });
  });
});
