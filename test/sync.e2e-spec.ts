import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import {
  deleteUsersWithPartners,
  registerVerifiedUser,
} from './helpers/auth-e2e.helper.js';

// PL-01: offline sync queue against the Dev database. Only RECEIPT is applied for now.
describe(
  'Offline Sync Queue & Conflict Review (PL-01 e2e)',
  { timeout: 120_000 },
  () => {
    let app: INestApplication<App>;
    let prisma: PrismaService;
    const s = `pl01${Date.now().toString(36)}`;
    const createdSyncPublicIds: string[] = [];
    const tokens = { gerente: '', vendedor: '', almacenista: '', cliente: '' };
    const ids = {
      warehouse: 0n,
      sellable: 0n,
      category: 0n,
      product: 0n,
      supplier: 0n,
      purchases: [] as bigint[],
    };
    let purchasePublicId = '';
    let batchPurchasePublicId = '';

    const gql = (
      query: string,
      variables: Record<string, unknown> = {},
      bearer?: string,
    ) => {
      let req = request(app.getHttpServer())
        .post('/graphql')
        .send({ query, variables });
      if (bearer) req = req.set('Authorization', `Bearer ${bearer}`);
      return req;
    };

    async function createUser(name: string, roleCode?: string) {
      const username = `${s}-${name}`;
      const signed = await registerVerifiedUser(app, prisma, {
        username,
        email: `${username}@example.test`,
        fullName: username,
        password: 'clave-de-prueba-1',
      });
      const user = await prisma.user.findUniqueOrThrow({
        where: { username },
        select: { id: true, publicId: true },
      });
      if (roleCode) {
        const role = await prisma.role.findUniqueOrThrow({
          where: { code: roleCode },
          select: { id: true },
        });
        await prisma.userRole.create({
          data: { userId: user.id, roleId: role.id },
        });
        await app.get(RbacService).invalidateUser(user.publicId);
      }
      return signed.accessToken;
    }

    async function createApprovedPurchase(
      suffix: string,
      orderedQty: string,
      authorId: bigint,
    ) {
      const usd = await prisma.currency.findUniqueOrThrow({
        where: { code: 'USD' },
        select: { id: true },
      });
      const purchase = await prisma.purchase.create({
        data: {
          orderNumber: `OC-${s}-${suffix}`,
          supplierId: ids.supplier,
          currencyId: usd.id,
          status: 'APPROVED',
          subtotalUsd: '0',
          totalUsd: '0',
          createdBy: authorId,
          purchaseLines: {
            create: [
              {
                productId: ids.product,
                orderedQty,
                unitCostUsd: '1.00',
                subtotalUsd: orderedQty,
                subtotalWithTaxUsd: orderedQty,
              },
            ],
          },
        },
      });
      ids.purchases.push(purchase.id);
      return purchase.publicId;
    }

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PasswordHasher)
        .useValue(new PasswordHasher({ logN: 10 }))
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
      prisma = app.get(PrismaService);

      tokens.gerente = await createUser('ger', 'GERENTE');
      tokens.vendedor = await createUser('ven', 'VENDEDOR');
      tokens.almacenista = await createUser('alm', 'ALMACENISTA');
      tokens.cliente = await createUser('cli');
      const author = await prisma.user.findUniqueOrThrow({
        where: { username: `${s}-alm` },
        select: { id: true },
      });

      const [unit, manufacturer] = await Promise.all([
        prisma.unitMeasure.findFirstOrThrow({ select: { id: true } }),
        prisma.manufacturer.findFirstOrThrow({ select: { id: true } }),
      ]);
      ids.warehouse = (
        await prisma.warehouse.create({
          data: { code: s.slice(0, 15), name: `Almacén ${s}` },
        })
      ).id;
      ids.sellable = (
        await prisma.stockLocation.create({
          data: {
            warehouseId: ids.warehouse,
            code: `${s}-A`,
            name: 'Estante',
            locationType: 'INTERNAL',
          },
        })
      ).id;
      ids.category = (
        await prisma.productCategory.create({
          data: { name: `Sync ${s}`, slug: `sync-${s}` },
        })
      ).id;
      ids.product = (
        await prisma.product.create({
          data: {
            categoryId: ids.category,
            unitMeasureId: unit.id,
            manufacturerId: manufacturer.id,
            oemCode: `${s}P`,
            internalSku: `${s}-P`,
            name: `Filtro ${s}`,
            priceUsd: '20',
          },
        })
      ).id;
      ids.supplier = (
        await prisma.partner.create({
          data: { taxId: s, name: `Proveedor ${s}`, partnerType: 'SUPPLIER' },
        })
      ).id;
      purchasePublicId = await createApprovedPurchase('1', '10', author.id);
      batchPurchasePublicId = await createApprovedPurchase(
        '2',
        '100',
        author.id,
      );
    }, 120_000);

    afterAll(async () => {
      if (prisma) {
        if (createdSyncPublicIds.length > 0) {
          await prisma.syncQueueLog.deleteMany({
            where: { publicId: { in: createdSyncPublicIds } },
          });
        }
        const userIds = (
          await prisma.user.findMany({
            where: { username: { startsWith: `${s}-` } },
            select: { id: true },
          })
        ).map((u) => u.id);
        const pickings = (
          await prisma.stockPicking.findMany({
            where: { purchaseId: { in: ids.purchases } },
            select: { id: true },
          })
        ).map((p) => p.id);
        const moves = (
          await prisma.stockMove.findMany({
            where: { pickingId: { in: pickings } },
            select: { id: true },
          })
        ).map((m) => m.id);
        await prisma.stockLayer.deleteMany({
          where: { stockMoveId: { in: moves } },
        });
        await prisma.stockMoveLine.deleteMany({
          where: { stockMoveId: { in: moves } },
        });
        await prisma.stockMove.deleteMany({ where: { id: { in: moves } } });
        await prisma.stockPicking.deleteMany({
          where: { id: { in: pickings } },
        });
        await prisma.stockInventoryCountLine.deleteMany({
          where: { productId: ids.product || -1n },
        });
        await prisma.stockInventoryCount.deleteMany({
          where: { publicId: { in: createdSyncPublicIds } },
        });
        await prisma.stockQuant.deleteMany({
          where: { productId: ids.product || -1n },
        });
        await prisma.purchaseLine.deleteMany({
          where: { purchaseId: { in: ids.purchases } },
        });
        await prisma.purchase.deleteMany({
          where: { id: { in: ids.purchases } },
        });
        await prisma.stockLocation.deleteMany({
          where: { warehouseId: ids.warehouse || -1n },
        });
        await prisma.warehouse.deleteMany({
          where: { id: ids.warehouse || -1n },
        });
        await prisma.product.deleteMany({ where: { id: ids.product || -1n } });
        await prisma.productCategory.deleteMany({
          where: { id: ids.category || -1n },
        });
        await prisma.partner.deleteMany({ where: { id: ids.supplier || -1n } });
        await prisma.userRole.deleteMany({
          where: { userId: { in: userIds } },
        });
        await prisma.userSecurity.deleteMany({
          where: { userId: { in: userIds } },
        });
        await deleteUsersWithPartners(prisma, userIds);
      }
      await app?.close();
    }, 120_000);

    const SYNC_MUTATION = `
    mutation($input: SyncBatchInput!) {
      syncOperations(input: $input) {
        publicId status conflictReason
        error { code field reason }
      }
    }
  `;
    const LIST_QUERY = `
    query($filter: SyncOperationsFilterInput, $take: Int) {
      syncOperations(filter: $filter, take: $take) { publicId status conflictReason }
    }
  `;
    const RESOLVE_MUTATION = `
    mutation($input: ResolveSyncOperationInput!) {
      resolveSyncOperation(input: $input) { publicId status reviewedBy resolvedAt }
    }
  `;

    const receiptOp = (
      publicId: string,
      qty: string,
      purchaseId = purchasePublicId,
    ) => ({
      publicId,
      operationType: 'RECEIPT',
      payload: {
        purchaseId,
        destLocationId: String(ids.sellable),
        lines: [{ productId: String(ids.product), qty }],
      },
      createdOfflineAt: new Date().toISOString(),
    });

    const sync = (
      operations: unknown[],
      token: string,
      deviceId = `dev-${s}`,
    ) =>
      gql(SYNC_MUTATION, { input: { deviceId, operations } }, token).expect(
        200,
      );

    it('needs sync.operation.submit, and inventory.receipt.create for a RECEIPT (VENDEDOR gets FORBIDDEN, nothing received)', async () => {
      const opId = randomUUID();
      createdSyncPublicIds.push(opId);

      const noSubmit = await gql(
        SYNC_MUTATION,
        { input: { deviceId: `dev-${s}`, operations: [receiptOp(opId, '1')] } },
        tokens.cliente,
      );
      expect(noSubmit.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

      const vendor = await sync([receiptOp(opId, '1')], tokens.vendedor);
      expect(vendor.body.errors).toBeUndefined();
      expect(vendor.body.data.syncOperations).toEqual([
        {
          publicId: opId,
          status: 'REJECTED',
          conflictReason: null,
          error: { code: 'FORBIDDEN', field: 'operationType', reason: null },
        },
      ]);
      expect(
        await prisma.syncQueueLog.count({ where: { publicId: opId } }),
      ).toBe(0);
      expect(
        await prisma.stockPicking.count({ where: { publicId: opId } }),
      ).toBe(0);
    });

    it('applies a RECEIPT against an approved purchase once: stock and receivedQty move, resends do not duplicate', async () => {
      const opId = randomUUID();
      createdSyncPublicIds.push(opId);

      for (let i = 0; i < 5; i++) {
        const res = await sync([receiptOp(opId, '2')], tokens.almacenista);
        expect(res.body.errors).toBeUndefined();
        expect(res.body.data.syncOperations).toEqual([
          {
            publicId: opId,
            status: 'APPLIED',
            conflictReason: null,
            error: null,
          },
        ]);
      }

      expect(
        await prisma.syncQueueLog.count({ where: { publicId: opId } }),
      ).toBe(1);
      expect(
        await prisma.stockPicking.count({ where: { publicId: opId } }),
      ).toBe(1);
      const purchase = await prisma.purchase.findUniqueOrThrow({
        where: { publicId: purchasePublicId },
        select: {
          status: true,
          purchaseLines: { select: { receivedQty: true } },
        },
      });
      expect(purchase.status).toBe('PARTIALLY_RECEIVED');
      expect(purchase.purchaseLines[0].receivedQty.toString()).toBe('2');
      const product = await prisma.product.findUniqueOrThrow({
        where: { id: ids.product },
        select: { qtyAvailable: true },
      });
      expect(product.qtyAvailable.toString()).toBe('2');
      const quants = await prisma.stockQuant.findMany({
        where: { productId: ids.product, locationId: ids.sellable },
        select: { qtyOnHand: true },
      });
      expect(quants.reduce((t, q) => t + Number(q.qtyOnHand), 0)).toBe(2);

      // The same publicId with other data is refused, not answered as a success
      const changed = await sync([receiptOp(opId, '3')], tokens.almacenista);
      expect(changed.body.data.syncOperations[0]).toMatchObject({
        status: 'REJECTED',
        error: { code: 'CONFLICT', field: 'publicId' },
      });
    });

    it('keeps QUICK_ORDER PENDING and refuses to ACCEPT it; INVENTORY_COUNT is recorded through SE-08', async () => {
      const quick = randomUUID();
      const count = randomUUID();
      const quickConflict = randomUUID();
      createdSyncPublicIds.push(quick, count, quickConflict);
      const now = new Date().toISOString();
      const quickOp = (publicId: string, expectedPriceUsd: string) => ({
        publicId,
        operationType: 'QUICK_ORDER',
        payload: {
          lines: [
            { productId: String(ids.product), qty: '1', expectedPriceUsd },
          ],
        },
        createdOfflineAt: now,
      });

      // VENDEDOR has sales.order.create: the quick order is queued, nothing is sold
      const sales = await prisma.sale.count();
      const vendor = await sync([quickOp(quick, '20.00')], tokens.vendedor);
      expect(vendor.body.errors).toBeUndefined();
      expect(vendor.body.data.syncOperations[0]).toMatchObject({
        publicId: quick,
        status: 'PENDING',
        error: null,
      });
      expect(await prisma.sale.count()).toBe(sales);

      // ALMACENISTA counts the 2 units received above: no difference, approved as recorded (SE-08)
      const counted = await sync(
        [
          {
            publicId: count,
            operationType: 'INVENTORY_COUNT',
            payload: {
              locationId: String(ids.sellable),
              productId: String(ids.product),
              countedQty: '2',
              baselineQty: '2',
              baselineAt: now,
            },
            createdOfflineAt: now,
          },
        ],
        tokens.almacenista,
      );
      expect(counted.body.errors).toBeUndefined();
      expect(counted.body.data.syncOperations[0]).toMatchObject({
        publicId: count,
        status: 'APPLIED',
      });
      const recorded = await prisma.stockInventoryCount.findUniqueOrThrow({
        where: { publicId: count },
        include: { stockInventoryCountLines: true },
      });
      expect(recorded.status).toBe('APPROVED');
      expect(
        recorded.stockInventoryCountLines[0].differenceQty.toString(),
      ).toBe('0');

      // A stale price is a conflict; it cannot be accepted until the quick order can be applied
      const conflict = await sync(
        [quickOp(quickConflict, '0.01')],
        tokens.vendedor,
      );
      expect(conflict.body.data.syncOperations[0]).toMatchObject({
        status: 'CONFLICT_DETECTED',
        conflictReason: `PRICE_CHANGED:${ids.product}`,
      });
      const accept = await gql(
        RESOLVE_MUTATION,
        {
          input: {
            publicId: quickConflict,
            decision: 'ACCEPT',
            reason: 'Precio aceptado',
          },
        },
        tokens.gerente,
      );
      expect(accept.body.errors?.[0]?.extensions?.code).toBe('CONFLICT');
      const discard = await gql(
        RESOLVE_MUTATION,
        {
          input: {
            publicId: quickConflict,
            decision: 'DISCARD',
            reason: 'Precio desactualizado',
          },
        },
        tokens.gerente,
      );
      expect(discard.body.data.resolveSyncOperation.status).toBe('DISCARDED');
    });

    it('stores a conflict for review; VENDEDOR cannot resolve it, GERENTE can, and a second resolution is refused', async () => {
      const conflictId = randomUUID();
      createdSyncPublicIds.push(conflictId);

      const conflictRes = await sync(
        [receiptOp(conflictId, '50')],
        tokens.almacenista,
      );
      expect(conflictRes.body.data.syncOperations[0]).toMatchObject({
        status: 'CONFLICT_DETECTED',
        conflictReason: `QTY_EXCEEDS_PENDING:${ids.product}`,
      });

      const vendorResolve = await gql(
        RESOLVE_MUTATION,
        {
          input: {
            publicId: conflictId,
            decision: 'DISCARD',
            reason: 'Intento sin permiso',
          },
        },
        tokens.vendedor,
      );
      expect(vendorResolve.body.errors?.[0]?.extensions?.code).toBe(
        'FORBIDDEN',
      );

      const mgrResolve = await gql(
        RESOLVE_MUTATION,
        {
          input: {
            publicId: conflictId,
            decision: 'DISCARD',
            reason: 'Cantidad mayor a la pendiente',
          },
        },
        tokens.gerente,
      ).expect(200);
      expect(mgrResolve.body.errors).toBeUndefined();
      expect(mgrResolve.body.data.resolveSyncOperation.status).toBe(
        'DISCARDED',
      );
      expect(mgrResolve.body.data.resolveSyncOperation.resolvedAt).toBeTruthy();

      const again = await gql(
        RESOLVE_MUTATION,
        {
          input: {
            publicId: conflictId,
            decision: 'DISCARD',
            reason: 'Otra vez',
          },
        },
        tokens.gerente,
      );
      expect(again.body.errors?.[0]?.extensions?.code).toBe('CONFLICT');

      const listed = await gql(
        LIST_QUERY,
        { filter: { deviceId: `dev-${s}` }, take: 20 },
        tokens.gerente,
      ).expect(200);
      expect(listed.body.data.syncOperations.length).toBeGreaterThanOrEqual(2);
    });

    it('processes a batch of 100 operations in less than 60 seconds (RF-04 / RT-04)', async () => {
      const baseMs = Date.now() - 60_000;
      const ops = Array.from({ length: 100 }, (_, i) => {
        const id = randomUUID();
        createdSyncPublicIds.push(id);
        return {
          ...receiptOp(id, '1', batchPurchasePublicId),
          createdOfflineAt: new Date(baseMs + i * 500).toISOString(),
        };
      });

      const startedAt = Date.now();
      const res = await sync(ops, tokens.almacenista, `batch-${s}`);
      const elapsedMs = Date.now() - startedAt;

      expect(res.body.errors).toBeUndefined();
      expect(res.body.data.syncOperations).toHaveLength(100);
      expect(
        res.body.data.syncOperations.every(
          (r: { status: string }) => r.status === 'APPLIED',
        ),
      ).toBe(true);
      expect(elapsedMs).toBeLessThan(60_000);
    });
  },
);
