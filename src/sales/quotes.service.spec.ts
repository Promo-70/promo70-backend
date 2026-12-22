import { GraphQLError } from 'graphql';
import type { AuditRecorder } from '../common/audit.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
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
  const pricing = {
    priceForCustomer: vi.fn((_partner: bigint, productId: bigint) => {
      const usd = prices.get(productId);
      return Promise.resolve(
        usd === undefined
          ? null
          : {
              usd: new Prisma.Decimal(usd),
              priceListId: 5n,
              priceListRuleId: productId === 100n ? 7n : null,
            },
      );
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
  return {
    repo,
    service,
    audit,
    customer,
    other,
    seller,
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

describe('QuotesService.convert, find and requote', () => {
  it('converts a quotation in force keeping prices and rate', async () => {
    const { service, customer } = setup();
    const quote = await service.request(
      { publicId: ID1, lines: LINES },
      customer,
    );
    const order = await service.convert(ID1, customer);
    expect(order).toMatchObject({
      status: 'CONFIRMED',
      totalUsd: quote.totalUsd,
      totalVes: quote.totalVes,
      rateId: 3n,
    });
    expect(order.confirmedAt).toBeInstanceOf(Date);
    expect(code(await service.convert(ID1, customer).catch((e) => e))).toBe(
      'CONFLICT',
    );
  });

  it('refuses an expired quotation and offers to quote again', async () => {
    const { service, repo, customer } = setup();
    await service.request({ publicId: ID1, lines: LINES }, customer);
    repo.sales[0].validUntil = new Date(Date.now() - 1000);
    const error = (await service
      .convert(ID1, customer)
      .catch((e) => e)) as GraphQLError;
    expect(error.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'validUntil', requote: true, quotePublicId: ID1 },
    });
    expect(repo.sales[0].status).toBe('QUOTATION');
    const fresh = await service.requote(ID1, ID2, customer);
    expect(fresh).toMatchObject({
      publicId: ID2,
      status: 'QUOTATION',
      customerId: 10n,
      orderNumber: 'V-000002',
    });
  });

  it("hides another customer's quotation; staff see and convert any", async () => {
    const { service, customer, other, seller } = setup();
    await service.request({ publicId: ID1, lines: LINES }, customer);
    expect(code(await service.find(ID1, other).catch((e) => e))).toBe(
      'NOT_FOUND',
    );
    expect(code(await service.convert(ID1, other).catch((e) => e))).toBe(
      'NOT_FOUND',
    );
    expect(await service.mine(other)).toEqual([]);
    expect((await service.find(ID1, seller)).publicId).toBe(ID1);
    expect((await service.convert(ID1, seller)).status).toBe('CONFIRMED');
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
