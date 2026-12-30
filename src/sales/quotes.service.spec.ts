import { GraphQLError } from 'graphql';
import type { AuditRecorder } from '../common/audit.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { validationError } from '../common/validation-error.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma, type Sale } from '../generated/prisma/client.js';
import type { PricingService } from '../pricing/pricing.service.js';
import type { RateService } from '../pricing/rate.service.js';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import type {
  NewQuote,
  QuoteCustomer,
  QuotesRepository,
  QuoteWithLines,
} from './quotes.repository.js';
import { QuotesService, type QuoteCaller } from './quotes.service.js';

const ID1 = '0190b3a0-0000-7000-8000-000000000001';
const ID2 = '0190b3a0-0000-7000-8000-000000000002';

class FakeQuotesRepository implements QuotesRepository {
  sales: QuoteWithLines[] = [];
  customers = new Map<bigint, QuoteCustomer>([
    [10n, { id: 10n, partnerType: 'CUSTOMER', isActive: true }],
    [11n, { id: 11n, partnerType: 'BOTH', isActive: true }],
    [12n, { id: 12n, partnerType: 'SUPPLIER', isActive: true }],
  ]);
  private seq = 0n;

  findByPublicId(publicId: string) {
    const sale = this.sales.find((s) => s.publicId === publicId);
    return Promise.resolve(sale ? { ...sale } : null);
  }
  list(filter: { customerId?: bigint | null }) {
    return Promise.resolve(
      this.sales.filter(
        (s) =>
          s.status === 'QUOTATION' &&
          (filter.customerId == null || s.customerId === filter.customerId),
      ),
    );
  }
  count(filter: { customerId?: bigint | null }) {
    return this.list(filter).then((l) => l.length);
  }
  customer(id: bigint) {
    return Promise.resolve(this.customers.get(id) ?? null);
  }
  baseCurrencyId() {
    return Promise.resolve(1n);
  }
  nextSaleSequence() {
    return Promise.resolve(++this.seq);
  }
  create(_tx: Tx, { lines, ...data }: NewQuote) {
    const sale = {
      ...data,
      id: BigInt(this.sales.length + 1),
      status: 'QUOTATION',
      confirmedAt: null,
      exchangeRateVes: new Prisma.Decimal(data.exchangeRateVes),
      totalUsd: new Prisma.Decimal(data.totalUsd),
      totalVes: new Prisma.Decimal(data.totalVes),
      lines: lines.map((l) => ({ productId: l.productId, qty: l.qty })),
      saved: lines,
    } as unknown as QuoteWithLines;
    this.sales.push(sale);
    return Promise.resolve({ ...sale });
  }
  lock() {
    return Promise.resolve();
  }
  confirm(_tx: Tx, id: bigint, now: Date) {
    const sale = this.sales.find((s) => s.id === id);
    if (!sale || sale.status !== 'QUOTATION' || !(sale.validUntil! > now))
      return Promise.resolve(false);
    Object.assign(sale, { status: 'CONFIRMED', confirmedAt: now });
    return Promise.resolve(true);
  }
}

function setup() {
  const repo = new FakeQuotesRepository();
  /** USD price by product id; 0 = no authorized price; missing = inactive product. */
  const prices = new Map<bigint, string>([
    [100n, '10.80'],
    [101n, '2.50'],
    [102n, '0'],
  ]);
  /** Lists compatible with each customer, default first; list 6 is 10 % below list 5. */
  const compatible = new Map<bigint, bigint[]>([
    [10n, [5n, 6n]],
    [11n, [5n]],
  ]);
  const listsOf = (partner: bigint) =>
    (compatible.get(partner) ?? []).map((id) => ({ id }));
  const pricing = {
    compatibleLists: vi.fn((partner: bigint) =>
      Promise.resolve(listsOf(partner)),
    ),
    customerPriceList: vi.fn(
      (partner: bigint, _now: Date, requested?: bigint | null) => {
        const lists = listsOf(partner);
        const defaultList = lists[0] ?? null;
        if (requested == null)
          return Promise.resolve({ list: defaultList, defaultList });
        const list = lists.find((l) => l.id === requested);
        if (!list)
          return Promise.reject(validationError('priceListId', 'INVALID'));
        return Promise.resolve({ list, defaultList });
      },
    ),
    priceWithList: vi.fn((list: { id: bigint } | null, productId: bigint) => {
      const usd = prices.get(productId);
      if (usd === undefined) return Promise.resolve(null);
      const base = new Prisma.Decimal(usd);
      return Promise.resolve({
        usd: list?.id === 6n ? base.mul('0.9') : base,
        priceListId: list?.id ?? null,
        priceListRuleId: productId === 100n && list?.id === 5n ? 7n : null,
      });
    }),
  } as unknown as PricingService;
  let rate: {
    id: bigint;
    rateValue: Prisma.Decimal;
    effectiveDate: Date;
  } | null = {
    id: 3n,
    rateValue: new Prisma.Decimal('123.456789'),
    effectiveDate: new Date('2026-12-22'),
  };
  const rates = {
    current: vi.fn(() => Promise.resolve(rate)),
  } as unknown as RateService;
  const parameters = {
    get: vi.fn(() => Promise.resolve(7)),
  } as unknown as SystemParameterService;
  const transactions = {
    run: <T>(fn: (tx: Tx) => Promise<T>) => fn({} as Tx),
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  const service = new QuotesService(
    repo,
    pricing,
    rates,
    parameters,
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
  const seller: QuoteCaller = {
    actor: { userId: 3n, traceId: 't' },
    partnerId: 99n,
    can: (p) => p === 'sales.quote.read' || p === 'sales.quote.create',
  };
  const manager: QuoteCaller = {
    actor: { userId: 4n, traceId: 't' },
    partnerId: 98n,
    can: (p) =>
      p === 'sales.quote.read' ||
      p === 'sales.quote.create' ||
      p === 'sales.priceList.override',
  };
  return {
    repo,
    service,
    audit,
    pricing,
    customer,
    other,
    seller,
    manager,
    noRate: () => (rate = null),
  };
}

const LINES = [
  { productId: 100n, qty: '3' },
  { productId: 101n, qty: '1.5' },
];
const code = (e: unknown) => (e as GraphQLError).extensions?.code;

describe('QuotesService.request', () => {
  it('prices with the customer list and the rate in force, freezes both currencies and sets the validity', async () => {
    const { service, repo, customer, audit } = setup();
    const before = Date.now();
    const quote = await service.request(
      { publicId: ID1, lines: LINES },
      customer,
    );
    expect(quote).toMatchObject({
      orderNumber: 'V-000001',
      customerId: 10n,
      sellerId: null,
      channel: 'WEB',
      status: 'QUOTATION',
      rateId: 3n,
      priceListId: 5n,
      subtotalUsd: '36.15',
      totalUsd: new Prisma.Decimal('36.15'),
      totalVes: new Prisma.Decimal('4462.96'),
    });
    expect(quote.validUntil!.getTime() - before).toBeGreaterThanOrEqual(
      7 * 86_400_000 - 1000,
    );
    const saved = (repo.sales[0] as unknown as { saved: NewQuote['lines'] })
      .saved;
    expect(saved[0]).toMatchObject({
      unitPriceUsd: '10.80',
      unitPriceVes: '1333.33',
      subtotalUsd: '32.40',
      priceListRuleId: 7n,
    });
    expect(saved[1]).toMatchObject({
      qty: '1.500',
      subtotalUsd: '3.75',
      subtotalVes: '462.96',
      priceListRuleId: null,
    });
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('adds the product tax on top and freezes it per line', async () => {
    const { service, repo, customer, pricing } = setup();
    const price = vi.mocked(pricing.priceWithList);
    const untaxed = price.getMockImplementation()!;
    // Product 100 pays IVA 16 %; product 101 is exempt.
    price.mockImplementation(async (list, productId, qty) => {
      const priced = await untaxed(list, productId, qty);
      return (
        priced && {
          ...priced,
          tax: productId === 100n ? { id: 9n, pct: '16.00' } : null,
        }
      );
    });
    const quote = await service.request(
      { publicId: ID1, lines: LINES },
      customer,
    );
    // 32.40 × 16 % = 5.184 -> 5.18; VES 5.18 × 123.456789 = 639.51
    expect(quote).toMatchObject({
      subtotalUsd: '36.15',
      taxTotalUsd: '5.18',
      taxTotalVes: '639.51',
      totalUsd: new Prisma.Decimal('41.33'),
      totalVes: new Prisma.Decimal('5102.47'),
    });
    const saved = (repo.sales[0] as unknown as { saved: NewQuote['lines'] })
      .saved;
    expect(saved[0]).toMatchObject({
      subtotalUsd: '32.40',
      taxId: 9n,
      taxPct: '16.00',
      taxAmountUsd: '5.18',
      taxAmountVes: '639.51',
    });
    expect(saved[1]).toMatchObject({
      taxId: null,
      taxPct: '0.00',
      taxAmountUsd: '0.00',
      taxAmountVes: '0.00',
    });
  });

  it('returns the same quotation for the same publicId, and refuses it with other lines', async () => {
    const { service, repo, customer } = setup();
    const first = await service.request(
      { publicId: ID1, lines: LINES },
      customer,
    );
    const again = await service.request(
      { publicId: ID1, lines: [...LINES].reverse() },
      customer,
    );
    expect(again.id).toBe(first.id);
    expect(repo.sales).toHaveLength(1);
    expect(
      code(
        await service
          .request({ publicId: ID1, lines: [LINES[0]] }, customer)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
  });

  it('refuses a product without an authorized price or inactive, and quotes nothing', async () => {
    const { service, repo, customer } = setup();
    await expectValidationError(
      service.request(
        { publicId: ID1, lines: [{ productId: 102n, qty: '1' }] },
        customer,
      ),
      'lines.0.productId',
      'INVALID',
    );
    await expectValidationError(
      service.request(
        { publicId: ID1, lines: [{ productId: 999n, qty: '1' }] },
        customer,
      ),
      'lines.0.productId',
      'INVALID',
    );
    expect(repo.sales).toHaveLength(0);
  });

  it('needs a publicId, a customer partner and a rate', async () => {
    const { service, customer, noRate } = setup();
    await expectValidationError(
      service.request({ lines: LINES }, customer),
      'publicId',
      'REQUIRED',
    );
    expect(
      code(
        await service
          .request(
            { publicId: ID1, lines: LINES },
            { ...customer, partnerId: null },
          )
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
    expect(
      code(
        await service
          .request(
            { publicId: ID1, lines: LINES },
            { ...customer, partnerId: 12n },
          )
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
    noRate();
    expect(
      code(
        await service
          .request({ publicId: ID1, lines: LINES }, customer)
          .catch((e) => e),
      ),
    ).toBe('SERVICE_UNAVAILABLE');
  });

  it('only staff quote for another customer or at the counter', async () => {
    const { service, customer, seller } = setup();
    expect(
      code(
        await service
          .request({ publicId: ID1, customerId: 11n, lines: LINES }, customer)
          .catch((e) => e),
      ),
    ).toBe('FORBIDDEN');
    await expectValidationError(
      service.request(
        { publicId: ID1, channel: 'COUNTER', lines: LINES },
        customer,
      ),
      'channel',
      'INVALID',
    );
    const quote = await service.request(
      { publicId: ID2, customerId: 11n, lines: LINES },
      seller,
    );
    expect(quote).toMatchObject({
      customerId: 11n,
      sellerId: 3n,
      channel: 'COUNTER',
    });
  });
});

describe('QuotesService find and requote', () => {
  it("requotes an expired quotation at today's prices", async () => {
    const { service, repo, customer } = setup();
    await service.request({ publicId: ID1, lines: LINES }, customer);
    repo.sales[0].validUntil = new Date(Date.now() - 1000);
    const fresh = await service.requote(ID1, ID2, customer);
    expect(fresh).toMatchObject({
      publicId: ID2,
      status: 'QUOTATION',
      customerId: 10n,
      orderNumber: 'V-000002',
    });
  });

  it("hides another customer's quotation; staff see any", async () => {
    const { service, customer, other, seller } = setup();
    await service.request({ publicId: ID1, lines: LINES }, customer);
    expect(code(await service.find(ID1, other).catch((e) => e))).toBe(
      'NOT_FOUND',
    );
    expect(await service.mine(other)).toEqual([]);
    expect((await service.find(ID1, seller)).publicId).toBe(ID1);
  });

  it("lists the caller's own quotations", async () => {
    const { service, customer, other } = setup();
    await service.request({ publicId: ID1, lines: LINES }, customer);
    await service.request({ publicId: ID2, lines: LINES }, other);
    expect((await service.mine(customer)).map((s: Sale) => s.publicId)).toEqual(
      [ID1],
    );
    expect(await service.count(null)).toBe(2);
  });
});

describe('QuotesService price list choice', () => {
  it("prices with the customer's default list when none is chosen", async () => {
    const { service, seller } = setup();
    const quote = await service.request(
      { publicId: ID1, customerId: 10n, lines: LINES },
      seller,
    );
    expect(quote.priceListId).toBe(5n);
  });

  it('refuses a chosen list without sales.priceList.override, before pricing anything', async () => {
    const { service, seller, customer, pricing, repo } = setup();
    for (const caller of [seller, customer]) {
      const err = await service
        .request(
          { publicId: ID1, customerId: 10n, lines: LINES, priceListId: 6n },
          caller,
        )
        .catch((e: unknown) => e);
      expect(code(err)).toBe('FORBIDDEN');
      expect((err as GraphQLError).extensions?.required).toEqual([
        'sales.priceList.override',
      ]);
    }
    expect(pricing.customerPriceList).not.toHaveBeenCalled();
    expect(repo.sales).toHaveLength(0);
  });

  it('prices with a compatible list chosen by a user with the permission and audits the default one', async () => {
    const { service, manager, repo, audit } = setup();
    const quote = await service.request(
      { publicId: ID1, customerId: 10n, lines: LINES, priceListId: 6n },
      manager,
    );
    expect(quote).toMatchObject({ priceListId: 6n, subtotalUsd: '32.54' });
    const saved = (repo.sales[0] as unknown as { saved: NewQuote['lines'] })
      .saved;
    expect(saved[0]).toMatchObject({
      unitPriceUsd: '9.72',
      priceListRuleId: null,
    });
    expect(audit.record).toHaveBeenCalledWith(
      manager.actor,
      expect.objectContaining({
        newValues: expect.objectContaining({
          priceListId: 6n,
          priceListOverride: { defaultPriceListId: 5n },
        }),
      }),
      expect.anything(),
    );
  });

  it('does not mark an override when the chosen list is the default one', async () => {
    const { service, manager, audit } = setup();
    await service.request(
      { publicId: ID1, customerId: 10n, lines: LINES, priceListId: 5n },
      manager,
    );
    const values = (
      audit.record.mock.calls[0] as unknown as [
        unknown,
        { newValues: Record<string, unknown> },
      ]
    )[1].newValues;
    expect(values).not.toHaveProperty('priceListOverride');
  });

  it('refuses a list that is not compatible with the customer', async () => {
    const { service, manager, repo } = setup();
    await expectValidationError(
      service.request(
        { publicId: ID1, customerId: 11n, lines: LINES, priceListId: 6n },
        manager,
      ),
      'priceListId',
      'INVALID',
    );
    expect(repo.sales).toHaveLength(0);
  });

  it('uses base prices when the customer has no compatible list', async () => {
    const { service, manager, repo } = setup();
    repo.customers.set(13n, {
      id: 13n,
      partnerType: 'CUSTOMER',
      isActive: true,
    });
    const quote = await service.request(
      { publicId: ID1, customerId: 13n, lines: LINES },
      manager,
    );
    expect(quote).toMatchObject({ priceListId: null, subtotalUsd: '36.15' });
  });

  it('treats a retry with another chosen list as a different request', async () => {
    const { service, manager } = setup();
    await service.request(
      { publicId: ID1, customerId: 10n, lines: LINES, priceListId: 6n },
      manager,
    );
    const err = await service
      .request(
        { publicId: ID1, customerId: 10n, lines: LINES, priceListId: 5n },
        manager,
      )
      .catch((e: unknown) => e);
    expect(code(err)).toBe('CONFLICT');
  });

  it('keeps the chosen list on requote for a user with the permission, and the default one otherwise', async () => {
    const { service, manager, customer } = setup();
    const chosen = await service.request(
      { publicId: ID1, customerId: 10n, lines: LINES, priceListId: 6n },
      manager,
    );
    const again = await service.requote(chosen.publicId, ID2, manager);
    expect(again.priceListId).toBe(6n);
    const own = await service.requote(
      chosen.publicId,
      '0190b3a0-0000-7000-8000-000000000003',
      customer,
    );
    expect(own.priceListId).toBe(5n);
  });
});
