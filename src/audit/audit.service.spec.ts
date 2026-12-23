import { Prisma } from '../generated/prisma/client.js';
import { runWithRequestContext } from '../common/request-context.js';
import type { Tx } from '../common/transaction.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from './audit.service.js';

const VALID_UUID = '01950000-0000-7000-8000-000000000002';

describe('AuditService', () => {
  const createPrismaMock = () => ({
    auditLog: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
  });

  it('record(entry, tx) uses the received tx and reads userId and traceId from RequestContext', async () => {
    const prisma = createPrismaMock();
    const service = new AuditService(prisma as unknown as PrismaService);
    const txCreate = vi.fn().mockResolvedValue({ id: 1n });
    const tx = { auditLog: { create: txCreate } } as unknown as Tx;

    await runWithRequestContext({ traceId: 'req-trace-123', userId: 99n }, () =>
      service.record(
        {
          action: 'UPDATE',
          entityName: 'Product',
          entityPublicId: VALID_UUID,
          oldValues: {
            priceUsd: new Prisma.Decimal('10.00'),
            passwordHash: 'secret',
          },
          newValues: {
            priceUsd: new Prisma.Decimal('12.50'),
            token: 'secret-tok',
          },
          reason: 'Actualización de precio',
        },
        tx,
      ),
    );

    expect(txCreate).toHaveBeenCalledTimes(1);
    expect(txCreate).toHaveBeenCalledWith({
      data: {
        userId: 99n,
        action: 'UPDATE',
        entityName: 'Product',
        entityPublicId: VALID_UUID,
        oldValues: { priceUsd: '10' },
        newValues: { priceUsd: '12.5' },
        reason: 'Actualización de precio',
        traceId: 'req-trace-123',
      },
    });
  });

  it('record(entry, tx) stores null userId for system tasks outside user auth', async () => {
    const service = new AuditService(
      createPrismaMock() as unknown as PrismaService,
    );
    const txCreate = vi.fn().mockResolvedValue({ id: 2n });
    const tx = { auditLog: { create: txCreate } } as unknown as Tx;

    await runWithRequestContext({ traceId: 'cron-trace', userId: null }, () =>
      service.record(
        {
          action: 'IMPORT',
          entityName: 'ImportBatch',
          entityPublicId: VALID_UUID,
        },
        tx,
      ),
    );

    expect(txCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: null,
        traceId: 'cron-trace',
        action: 'IMPORT',
      }),
    });
  });

  it('record(actor, entry, tx) supports the AuditRecorder contract', async () => {
    const service = new AuditService(
      createPrismaMock() as unknown as PrismaService,
    );
    const txCreate = vi.fn().mockResolvedValue({ id: 3n });
    const tx = { auditLog: { create: txCreate } } as unknown as Tx;

    await service.record(
      { userId: 7n, traceId: 'actor-trace' },
      {
        action: 'APPROVE',
        entityName: 'Purchase',
        entityPublicId: VALID_UUID,
        reason: 'Aprobado por gerente',
      },
      tx,
    );

    expect(txCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 7n,
        traceId: 'actor-trace',
        action: 'APPROVE',
        reason: 'Aprobado por gerente',
      }),
    });
  });

  it('throws if record() is called without an active transaction client (tx)', async () => {
    const service = new AuditService(
      createPrismaMock() as unknown as PrismaService,
    );
    await expect(
      service.record(
        { action: 'CREATE', entityName: 'Sale', entityPublicId: VALID_UUID },
        undefined as unknown as Tx,
      ),
    ).rejects.toThrow(/requires an active transaction/);
  });

  it('findMany and count query Prisma with date window and newest-first ordering', async () => {
    const prisma = createPrismaMock();
    prisma.auditLog.count.mockResolvedValueOnce(12);
    const service = new AuditService(prisma as unknown as PrismaService);
    const from = new Date('2026-12-01T00:00:00Z');
    const to = new Date('2026-12-20T00:00:00Z');

    await service.findMany(
      { from, to, entityName: 'Rate', action: 'CREATE' },
      10,
      25,
    );
    expect(prisma.auditLog.findMany).toHaveBeenCalledWith({
      where: {
        createdAt: { gte: from, lte: to },
        entityName: 'Rate',
        action: 'CREATE',
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: 10,
      take: 25,
    });

    await expect(service.count({ from, to, userId: 5n })).resolves.toBe(12);
    expect(prisma.auditLog.count).toHaveBeenCalledWith({
      where: {
        createdAt: { gte: from, lte: to },
        userId: 5n,
      },
    });
  });
});
