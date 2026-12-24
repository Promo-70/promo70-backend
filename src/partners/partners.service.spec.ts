import { GraphQLError } from 'graphql';
import type { AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma, type Partner } from '../generated/prisma/client.js';
import type {
  PartnersRepository,
  PartnerUsage,
} from './partners.repository.js';
import type { PartnerData } from './partners.rules.js';
import { PartnersService } from './partners.service.js';

const ACTOR = { userId: 1n, traceId: 't' };
const code = (e: unknown) => (e as GraphQLError).extensions?.code;

function setup() {
  const rows = new Map<bigint, Partner>();
  const usage: PartnerUsage = {
    users: 0,
    sales: 0,
    purchases: 0,
    repositionRules: 0,
    other: 0,
    balanceUsd: '0',
  };
  let next = 1n;
  const unique = (taxId?: string | null) => {
    if (taxId && [...rows.values()].some((p) => p.taxId === taxId))
      throw new Prisma.PrismaClientKnownRequestError('dup', {
        code: 'P2002',
        clientVersion: 'x',
      });
  };
  const repo: PartnersRepository = {
    list: () => Promise.resolve([...rows.values()]),
    count: () => Promise.resolve(rows.size),
    findById: (id) => Promise.resolve(rows.get(id) ?? null),
    create: (_tx, data: PartnerData) => {
      unique(data.taxId);
      const p = {
        id: next++,
        publicId: `p-${next}`,
        acceptsMarketingContact: false,
        ...data,
      } as unknown as Partner;
      rows.set(p.id, p);
      return Promise.resolve(p);
    },
    update: (_tx, id, data) => {
      unique(data.taxId);
      const p = { ...rows.get(id)!, ...data } as Partner;
      rows.set(id, p);
      return Promise.resolve(p);
    },
    delete: (_tx, id) => {
      rows.delete(id);
      return Promise.resolve();
    },
    lock: () => Promise.resolve(),
    usage: () => Promise.resolve(usage),
    priceListExists: (id) => Promise.resolve(id === 5n),
    paymentTermExists: () => Promise.resolve(true),
  };
  const transactions = {
    run: <T>(fn: (tx: Tx) => Promise<T>) => fn({} as Tx),
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  return {
    service: new PartnersService(repo, transactions, audit),
    usage,
    audit,
    rows,
  };
}

const CUSTOMER = {
  taxId: 'J123456789',
  name: 'Taller',
  partnerType: 'CUSTOMER',
};

describe('PartnersService', () => {
  it('creates an audited partner; credit fields need partners.credit.update', async () => {
    const { service, audit } = setup();
    expect(
      code(
        await service
          .create({ ...CUSTOMER, creditLimitUsd: '100' }, ACTOR, () => false)
          .catch((e) => e),
      ),
    ).toBe('FORBIDDEN');
    const partner = await service.create(
      { ...CUSTOMER, creditLimitUsd: '100', priceListId: 5n },
      ACTOR,
      () => true,
    );
    expect(partner).toMatchObject({
      taxId: 'J123456789',
      creditLimitUsd: '100',
      priceListId: 5n,
    });
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      expect.objectContaining({ action: 'CREATE', entityName: 'Partner' }),
      {},
    );
  });

  it('answers a repeated tax id with CONFLICT on taxId', async () => {
    const { service } = setup();
    await service.create(CUSTOMER, ACTOR, () => false);
    const error = (await service
      .create({ ...CUSTOMER, name: 'Otro' }, ACTOR, () => false)
      .catch((e) => e)) as GraphQLError;
    expect(error.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'taxId' },
    });
  });

  it('refuses removing the customer side while it has sales', async () => {
    const { service, usage } = setup();
    const partner = await service.create(CUSTOMER, ACTOR, () => false);
    usage.sales = 1;
    expect(
      code(
        await service
          .update(partner.id, { partnerType: 'SUPPLIER' }, ACTOR, () => true)
          .catch((e) => e),
      ),
    ).toBe('CONFLICT');
    expect(
      (
        await service.update(
          partner.id,
          { partnerType: 'BOTH' },
          ACTOR,
          () => true,
        )
      ).partnerType,
    ).toBe('BOTH');
  });

  it("keeps a customer's credit limit and payment term out of updatePartner (setCustomerCredit only)", async () => {
    const { service, audit } = setup();
    const partner = await service.create(
      { ...CUSTOMER, creditLimitUsd: '100', paymentTermId: 7n },
      ACTOR,
      () => true,
    );
    audit.record.mockClear();
    for (const [field, change] of [
      ['creditLimitUsd', { creditLimitUsd: '500' }],
      ['paymentTermId', { paymentTermId: 8n }],
      ['paymentTermId', { paymentTermId: null }],
    ] as const) {
      const error = (await service
        .update(partner.id, change, ACTOR, () => true)
        .catch((e) => e)) as GraphQLError;
      expect(error.extensions).toMatchObject({
        code: 'VAL-001',
        details: { field, reason: 'INVALID' },
      });
    }
    expect(audit.record).not.toHaveBeenCalled();
    // A form that sends the values the customer already has is accepted.
    const same = await service.update(
      partner.id,
      { name: 'Taller 2', creditLimitUsd: '100.00', paymentTermId: 7n },
      ACTOR,
      () => true,
    );
    expect(same).toMatchObject({ name: 'Taller 2', paymentTermId: 7n });
  });

  it('deletes only a partner nothing refers to', async () => {
    const { service, usage, rows } = setup();
    const partner = await service.create(CUSTOMER, ACTOR, () => false);
    usage.users = 1;
    expect(code(await service.delete(partner.id, ACTOR).catch((e) => e))).toBe(
      'CONFLICT',
    );
    usage.users = 0;
    await service.delete(partner.id, ACTOR);
    expect(rows.size).toBe(0);
  });

  it('a user edits their own record without touching credit', async () => {
    const { service } = setup();
    const partner = await service.create(CUSTOMER, ACTOR, () => false);
    const mine = await service.updateMine(
      partner.id,
      { phone: '0414', ...({ creditLimitUsd: '9' } as object) },
      ACTOR,
    );
    expect(mine.phone).toBe('0414');
    expect(mine.creditLimitUsd).toBeUndefined();
    expect(
      code(
        await service.updateMine(null, { phone: '1' }, ACTOR).catch((e) => e),
      ),
    ).toBe('NOT_FOUND');
  });
});
