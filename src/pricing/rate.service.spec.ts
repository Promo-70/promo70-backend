import { ConfigService } from '@nestjs/config';
import { GraphQLError } from 'graphql';
import type { AuditActor, AuditRecorder } from '../common/audit.js';
import { TransactionService } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { RateSource } from './bcv-rate.source.js';
import { RateService } from './rate.service.js';

const ACTOR: AuditActor = { userId: 7n, traceId: 'trace-1' };
const DAY = new Date('2026-12-21T04:00:00.000Z');

function rateRow(value: string, effectiveDate = DAY, publicId = 'r-1') {
  return {
    id: 1n,
    publicId,
    fromCurrencyId: 1n,
    toCurrencyId: 2n,
    rateValue: new Prisma.Decimal(value),
    effectiveDate,
    registeredBy: 7n,
    createdAt: new Date(),
  };
}

function setup(
  options: {
    sameDate?: ReturnType<typeof rateRow>;
    byPublicId?: ReturnType<typeof rateRow>;
    auditFails?: boolean;
    system?: boolean;
  } = {},
) {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn().mockResolvedValue([]),
    sale: { count: vi.fn().mockResolvedValue(0) },
    purchase: { count: vi.fn().mockResolvedValue(0) },
    invoice: { count: vi.fn().mockResolvedValue(0) },
    payment: { count: vi.fn().mockResolvedValue(0) },
    currency: {
      findUnique: vi.fn(({ where }: { where: { code: string } }) =>
        Promise.resolve({ id: where.code === 'USD' ? 1n : 2n }),
      ),
    },
    rate: {
      update: vi.fn(),
      delete: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(options.sameDate ?? null),
      findUnique: vi.fn().mockResolvedValue(options.byPublicId ?? null),
      create: vi.fn(
        ({
          data,
        }: {
          data: {
            rateValue: Prisma.Decimal;
            effectiveDate: Date;
            publicId?: string;
          };
        }) =>
          Promise.resolve({
            ...rateRow(
              data.rateValue.toString(),
              data.effectiveDate,
              data.publicId ?? 'new',
            ),
            ...data,
          }),
      ),
    },
  };
  let committed = false;
  const prisma = {
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => {
      const result = await fn(tx);
      committed = true;
      return result;
    }),
    rate: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    user: {
      findUnique: vi
        .fn()
        .mockResolvedValue(options.system === false ? null : { id: 99n }),
    },
  } as unknown as PrismaService & {
    rate: { findFirst: ReturnType<typeof vi.fn> };
  };
  const audit = {
    record: vi.fn(() =>
      options.auditFails
        ? Promise.reject(new Error('audit down'))
        : Promise.resolve(),
    ),
  } satisfies AuditRecorder;
  const source = {
    fetchUsdRate: vi
      .fn()
      .mockResolvedValue({ value: '947.402800', effectiveDate: DAY }),
  } satisfies RateSource;
  const service = new RateService(
    prisma,
    new TransactionService(prisma, new ConfigService({})),
    audit,
    source,
  );
  return { service, tx, prisma, audit, source, committed: () => committed };
}

describe('RateService.register', () => {
  it('inserts the rate with its user and audits it in the same transaction', async () => {
    const { service, tx, audit } = setup();
    const { rate, created } = await service.register(
      { rateValue: '947.4028', effectiveDate: DAY },
      ACTOR,
    );
    expect(created).toBe(true);
    expect(tx.rate.create).toHaveBeenCalledWith({
      data: {
        fromCurrencyId: 1n,
        toCurrencyId: 2n,
        rateValue: new Prisma.Decimal('947.4028'),
        effectiveDate: DAY,
        registeredBy: 7n,
      },
    });
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      {
        action: 'CREATE',
        entityName: 'Rate',
        entityPublicId: rate.publicId,
        newValues: rate,
      },
      tx,
    );
  });

  it('uses now when no effective date is sent', async () => {
    const { service, tx } = setup();
    const before = Date.now();
    await service.register({ rateValue: '40' }, ACTOR);
    const sent = tx.rate.create.mock.calls[0][0].data.effectiveDate as Date;
    expect(sent.getTime()).toBeGreaterThanOrEqual(before);
  });

  it('returns the existing rate when the same value is registered again for that date', async () => {
    const existing = rateRow('947.402800');
    const { service, tx, audit } = setup({ sameDate: existing });
    await expect(
      service.register({ rateValue: '947.4028', effectiveDate: DAY }, ACTOR),
    ).resolves.toEqual({ rate: existing, created: false });
    expect(tx.rate.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects another value for a date already registered as CONFLICT on effectiveDate', async () => {
    const { service, tx } = setup({ sameDate: rateRow('900') });
    const error = await service
      .register({ rateValue: '947.4028', effectiveDate: DAY }, ACTOR)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'effectiveDate' },
    });
    expect(tx.rate.create).not.toHaveBeenCalled();
  });

  it('a retry with the same publicId returns the same rate instead of a second row', async () => {
    const publicId = '0193b3a0-7c2e-7a1b-9f00-123456789abc';
    const existing = rateRow('40', DAY, publicId);
    const { service, tx } = setup({ byPublicId: existing });
    await expect(
      service.register(
        { publicId, rateValue: '40', effectiveDate: DAY },
        ACTOR,
      ),
    ).resolves.toEqual({ rate: existing, created: false });
    expect(tx.rate.create).not.toHaveBeenCalled();
  });

  it('rolls the rate back when the audit entry cannot be written', async () => {
    const { service, tx, committed } = setup({ auditFails: true });
    await expect(
      service.register({ rateValue: '40', effectiveDate: DAY }, ACTOR),
    ).rejects.toThrow('audit down');
    expect(tx.rate.create).toHaveBeenCalled();
    expect(committed()).toBe(false);
  });
});

describe('RateService.current and at', () => {
  it('takes the latest USD to VES rate whose date is not after the moment asked (future rates wait)', async () => {
    const { service, prisma } = setup();
    await service.at(DAY);
    expect(prisma.rate.findFirst).toHaveBeenCalledWith({
      where: {
        fromCurrency: { code: 'USD' },
        toCurrency: { code: 'VES' },
        effectiveDate: { lte: DAY },
      },
      orderBy: [{ effectiveDate: 'desc' }, { id: 'desc' }],
    });
  });
});

describe('RateService.syncFromBcv', () => {
  it('registers the published rate signed by the system user', async () => {
    const { service, tx, audit } = setup();
    const { created } = await service.syncFromBcv();
    expect(created).toBe(true);
    expect(tx.rate.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        rateValue: new Prisma.Decimal('947.4028'),
        effectiveDate: DAY,
        registeredBy: 99n,
      }),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 99n,
        traceId: expect.stringMatching(/^bcv-sync-/),
      }),
      expect.anything(),
      tx,
    );
  });

  it('keeps the signed-in user when someone runs it by hand', async () => {
    const { service, tx } = setup();
    await service.syncFromBcv(ACTOR);
    expect(tx.rate.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ registeredBy: 7n }),
    });
  });

  it('saves nothing when the BCV page cannot be read', async () => {
    const { service, source, tx } = setup();
    source.fetchUsdRate.mockRejectedValue(new Error('BCV answered HTTP 503'));
    await expect(service.syncFromBcv()).rejects.toThrow('HTTP 503');
    expect(tx.rate.create).not.toHaveBeenCalled();
  });
});

describe('RateService.update and delete (manual corrections)', () => {
  it('corrects an unused rate and audits the old and new value', async () => {
    const current = rateRow('900');
    const { service, tx, audit } = setup();
    tx.rate.findUnique.mockResolvedValue(current);
    const updated = { ...current, rateValue: new Prisma.Decimal('947.4028') };
    tx.rate.update.mockResolvedValue(updated);
    await expect(
      service.update(1n, { rateValue: '947.4028' }, ACTOR),
    ).resolves.toBe(updated);
    expect(tx.$queryRaw).toHaveBeenCalled(); // row locked first
    expect(tx.rate.update).toHaveBeenCalledWith({
      where: { id: 1n },
      data: { rateValue: new Prisma.Decimal('947.4028') },
    });
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      {
        action: 'UPDATE',
        entityName: 'Rate',
        entityPublicId: 'r-1',
        oldValues: current,
        newValues: updated,
      },
      tx,
    );
  });

  it('rejects moving a rate to a date that already has one', async () => {
    const { service, tx } = setup({ sameDate: rateRow('950') });
    tx.rate.findUnique.mockResolvedValue(
      rateRow('900', new Date('2026-12-20T04:00:00Z')),
    );
    const error = await service
      .update(1n, { effectiveDate: DAY }, ACTOR)
      .catch((e: unknown) => e);
    expect((error as GraphQLError).extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'effectiveDate' },
    });
    expect(tx.rate.update).not.toHaveBeenCalled();
  });

  it('deletes an unused rate and audits the full row', async () => {
    const current = rateRow('900');
    const { service, tx, audit } = setup();
    tx.rate.findUnique.mockResolvedValue(current);
    await expect(service.delete(1n, ACTOR)).resolves.toBe(current);
    expect(tx.rate.delete).toHaveBeenCalledWith({ where: { id: 1n } });
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      {
        action: 'DELETE',
        entityName: 'Rate',
        entityPublicId: 'r-1',
        oldValues: current,
      },
      tx,
    );
  });

  it('a rate already used by a sale can be neither changed nor deleted', async () => {
    const { service, tx } = setup();
    tx.rate.findUnique.mockResolvedValue(rateRow('900'));
    tx.sale.count.mockResolvedValue(1);
    for (const attempt of [
      service.update(1n, { rateValue: '950' }, ACTOR),
      service.delete(1n, ACTOR),
    ]) {
      const error = await attempt.catch((e: unknown) => e);
      expect((error as GraphQLError).extensions).toMatchObject({
        code: 'CONFLICT',
        details: { field: 'id' },
      });
    }
    expect(tx.rate.update).not.toHaveBeenCalled();
    expect(tx.rate.delete).not.toHaveBeenCalled();
  });

  it('an unknown rate is NOT_FOUND', async () => {
    const { service } = setup();
    const error = await service.delete(404n, ACTOR).catch((e: unknown) => e);
    expect((error as GraphQLError).extensions.code).toBe('NOT_FOUND');
  });
});
