import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { GraphQLError } from 'graphql';
import { randomUUID } from 'node:crypto';
import { idempotent, isPublicIdConflict } from '../src/common/idempotency.js';
import { takeStock } from '../src/common/stock.js';
import { findMoveOrigin } from '../src/common/stock-move-origin.js';
import { TransactionService, type Tx } from '../src/common/transaction.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

/** UUIDv7-shaped id, as the devices generate it. */
function uuidv7(): string {
  const hex = Date.now().toString(16).padStart(12, '0');
  const rand = randomUUID().replace(/-/g, '');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${rand.slice(13, 16)}-${((parseInt(rand[16], 16) & 0x3) | 0x8).toString(16)}${rand.slice(17, 20)}-${rand.slice(20, 32)}`;
}

describe('Transactions and idempotency (e2e, Dev database)', () => {
  let prisma: PrismaService;
  let transactions: TransactionService;
  let close: () => Promise<void>;
  const s = Date.now().toString(36).toUpperCase();
  const created = { syncIds: [] as bigint[], manufacturerName: `E2E-TX-${s}` };
  const fx = {} as {
    userId: bigint;
    productId: bigint;
    warehouseId: bigint;
    internalId: bigint;
    lossId: bigint;
    reasonId: bigint;
    countId: bigint;
    pickingId: bigint;
    moveId: bigint;
    quantId: bigint;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule],
    }).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    close = () => app.close();
    prisma = app.get(PrismaService);
    transactions = app.get(TransactionService);

    const [user, product] = await Promise.all([
      prisma.user.findFirstOrThrow({ select: { id: true } }),
      prisma.product.findFirstOrThrow({ select: { id: true } }),
    ]);
    fx.userId = user.id;
    fx.productId = product.id;

    const warehouse = await prisma.warehouse.create({
      data: { code: `E2E-${s}`, name: 'Almacén E2E' },
    });
    fx.warehouseId = warehouse.id;
    const [internal, loss, reason] = await Promise.all([
      prisma.stockLocation.create({
        data: {
          warehouseId: warehouse.id,
          code: `E2E-${s}-INT`,
          name: 'Estante E2E',
          locationType: 'INTERNAL',
        },
      }),
      prisma.stockLocation.create({
        data: {
          warehouseId: warehouse.id,
          code: `E2E-${s}-LOSS`,
          name: 'Pérdida E2E',
          locationType: 'INVENTORY_LOSS',
          isSellable: false,
        },
      }),
      prisma.reasonStockMove.create({
        data: { code: `E2E-${s}`, name: 'Ajuste E2E' },
      }),
    ]);
    Object.assign(fx, {
      internalId: internal.id,
      lossId: loss.id,
      reasonId: reason.id,
    });

    const count = await prisma.stockInventoryCount.create({
      data: {
        warehouseId: warehouse.id,
        locationId: internal.id,
        countedBy: user.id,
      },
    });
    const picking = await prisma.stockPicking.create({
      data: {
        pickingNumber: `E2E-${s}`,
        pickingType: 'INVENTORY_ADJUSTMENT',
        sourceLocationId: internal.id,
        destLocationId: loss.id,
        inventoryCountId: count.id,
        reasonId: reason.id,
        createdBy: user.id,
      },
    });
    const move = await prisma.stockMove.create({
      data: {
        pickingId: picking.id,
        productId: product.id,
        sourceLocationId: internal.id,
        destLocationId: loss.id,
        expectedQty: 1,
      },
    });
    const quant = await prisma.stockQuant.create({
      data: { productId: product.id, locationId: internal.id, qtyOnHand: 5 },
    });
    Object.assign(fx, {
      countId: count.id,
      pickingId: picking.id,
      moveId: move.id,
      quantId: quant.id,
    });
  });

  afterAll(async () => {
    if (prisma) {
      await prisma.syncQueueLog.deleteMany({
        where: { id: { in: created.syncIds } },
      });
      await prisma.manufacturer.deleteMany({
        where: { name: created.manufacturerName },
      });
      if (fx.moveId)
        await prisma.stockMove.delete({ where: { id: fx.moveId } });
      if (fx.pickingId)
        await prisma.stockPicking.delete({ where: { id: fx.pickingId } });
      if (fx.countId)
        await prisma.stockInventoryCount.delete({ where: { id: fx.countId } });
      if (fx.quantId)
        await prisma.stockQuant.delete({ where: { id: fx.quantId } });
      await prisma.stockLocation.deleteMany({
        where: { warehouseId: fx.warehouseId },
      });
      if (fx.reasonId)
        await prisma.reasonStockMove.delete({ where: { id: fx.reasonId } });
      if (fx.warehouseId)
        await prisma.warehouse.delete({ where: { id: fx.warehouseId } });
    }
    await close?.();
  });

  it('a failure in the second step leaves no partial change', async () => {
    const failure = transactions.run(async (tx) => {
      await tx.manufacturer.create({
        data: { name: created.manufacturerName },
      });
      await tx.warehouse.create({
        data: { code: `E2E-${s}`, name: 'Duplicado' },
      }); // code already taken: P2002
    });
    await expect(failure).rejects.toMatchObject({
      extensions: { code: 'CONFLICT' },
    });
    expect(
      await prisma.manufacturer.count({
        where: { name: created.manufacturerName },
      }),
    ).toBe(0);

    const business = transactions.run(async (tx) => {
      await tx.manufacturer.create({
        data: { name: created.manufacturerName },
      });
      throw new GraphQLError('Pago inválido', {
        extensions: { code: 'VAL-001' },
      });
    });
    await expect(business).rejects.toThrow('Pago inválido');
    expect(
      await prisma.manufacturer.count({
        where: { name: created.manufacturerName },
      }),
    ).toBe(0);
  });

  const syncSteps = (tx: Tx, publicId: string, deviceId: string) => ({
    find: () => tx.syncQueueLog.findUnique({ where: { publicId } }),
    create: () =>
      tx.syncQueueLog.create({
        data: {
          publicId,
          userId: fx.userId,
          deviceId,
          operationType: 'E2E_ORDER',
          payload: { items: 1 },
          createdOfflineAt: new Date('2026-12-01T12:00:00Z'),
        },
      }),
    same: (existing: { deviceId: string }) => existing.deviceId === deviceId,
  });

  it('10 concurrent requests with the same publicId leave one row and get the same result', async () => {
    const publicId = uuidv7();
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        transactions.run((tx) =>
          idempotent(publicId, syncSteps(tx, publicId, 'device-a')),
        ),
      ),
    );
    created.syncIds.push(results[0].id);
    expect(new Set(results.map((r) => r.id.toString())).size).toBe(1);
    expect(await prisma.syncQueueLog.count({ where: { publicId } })).toBe(1);

    // The same publicId with different data is a CONFLICT and does not touch the row
    const conflict = await transactions
      .run((tx) => idempotent(publicId, syncSteps(tx, publicId, 'device-b')))
      .catch((e: unknown) => e);
    expect((conflict as GraphQLError).extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'publicId' },
    });
    expect(
      (await prisma.syncQueueLog.findUniqueOrThrow({ where: { publicId } }))
        .deviceId,
    ).toBe('device-a');
  });

  it('recognizes the real unique violation on public_id (the race signal)', async () => {
    const publicId = uuidv7();
    const first = await syncSteps(
      prisma as unknown as Tx,
      publicId,
      'device-a',
    ).create();
    created.syncIds.push(first.id);
    const duplicate = await syncSteps(
      prisma as unknown as Tx,
      publicId,
      'device-a',
    )
      .create()
      .catch((e: unknown) => e);
    expect(isPublicIdConflict(duplicate)).toBe(true);
  });

  it('two concurrent stock outs of the same product never leave negative stock', async () => {
    const out = () =>
      transactions.run((tx) =>
        takeStock(tx, [
          { quantId: fx.quantId, productId: fx.productId, qty: '3' },
        ]),
      );
    const results = await Promise.allSettled([out(), out()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(
      (r) => r.status === 'rejected',
    ) as PromiseRejectedResult;
    expect((rejected.reason as GraphQLError).extensions.code).toBe(
      'INSUFFICIENT_STOCK',
    );
    const quant = await prisma.stockQuant.findUniqueOrThrow({
      where: { id: fx.quantId },
    });
    expect(quant.qtyOnHand.toString()).toBe('2');
  });

  it('a stock move returns its part and its source document', async () => {
    const origin = await findMoveOrigin(prisma, fx.moveId);
    expect(origin).toMatchObject({
      move: { id: fx.moveId },
      product: { id: fx.productId },
      picking: { id: fx.pickingId, pickingType: 'INVENTORY_ADJUSTMENT' },
      document: { kind: 'INVENTORY_COUNT', id: fx.countId },
    });
    expect(await findMoveOrigin(prisma, -1n)).toBeNull();
  });
});
