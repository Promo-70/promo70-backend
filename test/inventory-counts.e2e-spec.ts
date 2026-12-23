import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { TransactionService } from './../src/common/transaction.js';
import { InventoryService } from './../src/inventory/inventory.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import {
  deleteUsersWithPartners,
  registerVerifiedUser,
} from './helpers/auth-e2e.helper.js';

// SE-08: physical counts, differences and adjustments approved by a supervisor, on Dev.
describe('Inventory counts (e2e, SE-08)', { timeout: 180_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `se08${Date.now().toString(36)}`;
  const tokens = { almacenista: '', gerente: '', vendedor: '' };
  const ids = { maker: 0n, product: 0n, warehouse: 0n, shelf: 0n };
  const countIds: string[] = [];

  type Body = {
    data?: Record<string, any>;
    errors?: { message: string; extensions: Record<string, any> }[];
  };
  const gql = async (
    query: string,
    variables: Record<string, unknown>,
    token: string,
  ) =>
    (
      await request(app.getHttpServer())
        .post('/graphql')
        .set('Authorization', `Bearer ${token}`)
        .send({ query, variables })
    ).body as Body;
  const ok = async (
    query: string,
    variables: Record<string, unknown>,
    token: string,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };

  async function signUp(name: string, roleCode: string) {
    const username = `${s}-${name}`;
    const signed = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: `Usuario ${name}`,
      password: 'clave-de-prueba-1',
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { username },
      select: { id: true, publicId: true },
    });
    const role = await prisma.role.findUniqueOrThrow({
      where: { code: roleCode },
    });
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id },
    });
    await app.get(RbacService).invalidateUser(user.publicId);
    return signed.accessToken;
  }

  const COUNT_FIELDS = `publicId status countedBy reviewedBy investigationCause
    stockInventoryCountLines { productId systemQty countedQty differenceQty reasonId }`;
  const SUBMIT = `mutation($i: SubmitInventoryCountInput!) { submitInventoryCount(input: $i) { ${COUNT_FIELDS} } }`;
  const APPROVE = `mutation($i: ApproveInventoryAdjustmentInput!) { approveInventoryAdjustment(input: $i) { ${COUNT_FIELDS} } }`;
  const REJECT = `mutation($i: RejectInventoryAdjustmentInput!) { rejectInventoryAdjustment(input: $i) { ${COUNT_FIELDS} } }`;
  const LIST = `query($s: InventoryCountStatus, $l: BigInt) { inventoryCounts(status: $s, locationId: $l) { publicId status }
    inventoryCountsCount(status: $s, locationId: $l) }`;
  const submit = (countedQty: string) => {
    const publicId = randomUUID();
    countIds.push(publicId);
    return {
      i: {
        publicId,
        locationId: ids.shelf.toString(),
        lines: [{ productId: ids.product.toString(), countedQty }],
      },
    };
  };
  const onHand = async () =>
    (
      await prisma.stockQuant.findFirstOrThrow({
        where: { productId: ids.product, locationId: ids.shelf },
      })
    ).qtyOnHand.toString();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const category = await prisma.productCategory.findFirstOrThrow({
      select: { id: true },
    });
    const unit = await prisma.unitMeasure.findFirstOrThrow({
      select: { id: true },
    });
    ids.maker = (
      await prisma.manufacturer.create({ data: { name: `${s}-maker` } })
    ).id;
    ids.product = (
      await prisma.product.create({
        data: {
          internalSku: `${s.toUpperCase()}-1`,
          oemCode: 'OEM-SE08',
          name: 'Bujía',
          categoryId: category.id,
          unitMeasureId: unit.id,
          manufacturerId: ids.maker,
          priceUsd: '5.00',
          costUsd: '2.00',
        },
      })
    ).id;
    ids.warehouse = (
      await prisma.warehouse.create({
        data: { code: s.toUpperCase().slice(0, 20), name: 'Almacén e2e' },
      })
    ).id;
    ids.shelf = (
      await prisma.stockLocation.create({
        data: {
          warehouseId: ids.warehouse,
          code: `${s}-A1`,
          name: 'Estante e2e',
          locationType: 'INTERNAL',
        },
      })
    ).id;
    await prisma.stockQuant.create({
      data: { productId: ids.product, locationId: ids.shelf, qtyOnHand: '10' },
    });
    await app
      .get(TransactionService)
      .run((tx) => app.get(InventoryService).refresh(tx, [ids.product]));

    tokens.almacenista = await signUp('alm', 'ALMACENISTA');
    tokens.gerente = await signUp('ger', 'GERENTE');
    tokens.vendedor = await signUp('ven', 'VENDEDOR');
  }, 180_000);

  afterAll(async () => {
    if (prisma) {
      const userIds = (
        await prisma.user.findMany({
          where: { username: { startsWith: `${s}-` } },
          select: { id: true },
        })
      ).map((u) => u.id);
      const pickings = (
        await prisma.stockPicking.findMany({
          where: {
            OR: [
              { destLocationId: ids.shelf || -1n },
              { sourceLocationId: ids.shelf || -1n },
            ],
          },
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
      await prisma.stockPicking.deleteMany({ where: { id: { in: pickings } } });
      await prisma.stockInventoryCountLine.deleteMany({
        where: { productId: ids.product || -1n },
      });
      await prisma.stockInventoryCount.deleteMany({
        where: { locationId: ids.shelf || -1n },
      });
      await prisma.stockQuant.deleteMany({
        where: { productId: ids.product || -1n },
      });
      await prisma.stockLocation.deleteMany({
        where: { warehouseId: ids.warehouse || -1n },
      });
      await prisma.warehouse.deleteMany({
        where: { id: ids.warehouse || -1n },
      });
      await prisma.product.deleteMany({ where: { id: ids.product || -1n } });
      await prisma.manufacturer.deleteMany({ where: { id: ids.maker || -1n } });
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSecurity.deleteMany({
        where: { userId: { in: userIds } },
      });
      await deleteUsersWithPartners(prisma, userIds);
    }
    await app?.close();
  }, 180_000);

  it('the storekeeper counts; only a supervisor other than the counter approves, and stock follows', async () => {
    // A seller cannot count.
    expect(
      (await gql(SUBMIT, submit('8'), tokens.vendedor)).errors![0].extensions
        .code,
    ).toBe('FORBIDDEN');

    const vars = submit('8');
    const count = (await ok(SUBMIT, vars, tokens.almacenista))
      .submitInventoryCount;
    expect(count.status).toBe('PENDING_APPROVAL');
    expect(count.stockInventoryCountLines[0]).toMatchObject({
      systemQty: '10',
      countedQty: '8',
      differenceQty: '-2',
    });
    // A retry returns the same count.
    const again = (await ok(SUBMIT, vars, tokens.almacenista))
      .submitInventoryCount;
    expect(again.publicId).toBe(count.publicId);
    expect(
      (
        await ok(
          LIST,
          { s: 'PENDING_APPROVAL', l: ids.shelf.toString() },
          tokens.gerente,
        )
      ).inventoryCountsCount,
    ).toBe(1);

    // The storekeeper cannot approve; stock untouched while pending.
    const approve = {
      i: { publicId: count.publicId, cause: 'Dos bujías rotas' },
    };
    expect(
      (await gql(APPROVE, approve, tokens.almacenista)).errors![0].extensions
        .code,
    ).toBe('FORBIDDEN');
    expect(await onHand()).toBe('10');

    // Two approvals at once: one adjusts, the other finds it already reviewed.
    const both = await Promise.all([
      gql(APPROVE, approve, tokens.gerente),
      gql(APPROVE, approve, tokens.gerente),
    ]);
    expect(both.filter((b) => !b.errors)).toHaveLength(1);
    expect(both.find((b) => b.errors)!.errors![0].extensions.code).toBe(
      'CONFLICT',
    );
    const approved = both.find((b) => !b.errors)!.data!
      .approveInventoryAdjustment;
    expect(approved).toMatchObject({
      status: 'APPROVED',
      investigationCause: 'Dos bujías rotas',
    });
    expect(approved.stockInventoryCountLines[0].reasonId).not.toBeNull();
    expect(await onHand()).toBe('8');
    expect(
      (
        await prisma.product.findUniqueOrThrow({ where: { id: ids.product } })
      ).qtyAvailable.toString(),
    ).toBe('8');
    expect(
      await prisma.stockPicking.count({
        where: {
          pickingType: 'INVENTORY_ADJUSTMENT',
          destLocationId: ids.shelf,
        },
      }),
    ).toBe(1);
    const audit = await prisma.auditLog.findMany({
      where: { entityPublicId: count.publicId },
      select: { action: true, reason: true },
      orderBy: { id: 'asc' },
    });
    expect(audit).toEqual([
      { action: 'CREATE', reason: null },
      { action: 'APPROVE', reason: 'Dos bujías rotas' },
    ]);
  });

  it('a supervisor cannot approve their own count; a rejection keeps stock', async () => {
    const own = (await ok(SUBMIT, submit('5'), tokens.gerente))
      .submitInventoryCount;
    const self = await gql(
      APPROVE,
      { i: { publicId: own.publicId, cause: 'x' } },
      tokens.gerente,
    );
    expect(self.errors![0].extensions.code).toBe('CONFLICT');

    // Rejecting is also a review: not by the counter either.
    const selfReject = await gql(
      REJECT,
      { i: { publicId: own.publicId, reason: 'Contó otro estante' } },
      tokens.gerente,
    );
    expect(selfReject.errors![0].extensions.code).toBe('CONFLICT');

    const theirs = (await ok(SUBMIT, submit('12'), tokens.almacenista))
      .submitInventoryCount;
    const done = (
      await ok(
        REJECT,
        { i: { publicId: theirs.publicId, reason: 'Contó otro estante' } },
        tokens.gerente,
      )
    ).rejectInventoryAdjustment;
    expect(done.status).toBe('REJECTED');
    expect(await onHand()).toBe('8');
  });

  it('stock that moved since the count makes the approval a conflict', async () => {
    const count = (await ok(SUBMIT, submit('7'), tokens.almacenista))
      .submitInventoryCount;
    await prisma.stockQuant.updateMany({
      where: { productId: ids.product, locationId: ids.shelf },
      data: { qtyOnHand: '9' },
    });
    const stale = await gql(
      APPROVE,
      { i: { publicId: count.publicId, cause: 'x' } },
      tokens.gerente,
    );
    expect(stale.errors![0].extensions.code).toBe('CONFLICT');
    expect(await onHand()).toBe('9');
  });
});
