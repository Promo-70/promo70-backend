import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser, deleteUsersWithPartners } from './helpers/auth-e2e.helper.js';

// SE-07: receipts against purchase orders, against the Dev database.
describe('Inventory receipts (e2e, SE-07)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `se07${Date.now().toString(36)}`;
  const tokens = { almacenista: '', vendedor: '' };
  const ids = {
    warehouse: 0n,
    sellable: 0n,
    damaged: 0n,
    category: 0n,
    product: 0n,
    supplier: 0n,
    purchase: 0n,
    purchasePublicId: '',
  };
  const receiptId = `01900000-0000-7000-8000-${Date.now().toString(16).padStart(12, '0').slice(-12)}`;

  type Body = {
    data?: Record<string, any>;
    errors?: { message: string; extensions: Record<string, any> }[];
  };
  const gql = async (
    query: string,
    variables: Record<string, unknown> = {},
    token: string | false = tokens.almacenista,
  ) => {
    let req = request(app.getHttpServer())
      .post('/graphql')
      .send({ query, variables });
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return (await req).body as Body;
  };
  const ok = async (
    query: string,
    variables: Record<string, unknown> = {},
    token: string | false = tokens.almacenista,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };
  const errorOf = async (
    query: string,
    variables: Record<string, unknown> = {},
    token: string | false = tokens.almacenista,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeDefined();
    return body.errors![0].extensions;
  };

  async function signUpAs(name: string, roleCode: string) {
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
    const role = await prisma.role.findUniqueOrThrow({
      where: { code: roleCode },
      select: { id: true },
    });
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id },
    });
    await app.get(RbacService).invalidateUser(user.publicId);
    return signed.accessToken;
  }

  const RECEIVE = `mutation($i: ReceivePurchaseInput!) {
    receivePurchase(input: $i) {
      picking { id publicId pickingNumber pickingType status }
      differences { productId orderedQty previouslyReceivedQty receivedNowQty shortageQty excessQty }
    }
  }`;

  /** Product totals and the sums of its quants, which must agree after every receipt. */
  async function stockOf(productId: bigint) {
    const product = await prisma.product.findUniqueOrThrow({
      where: { id: productId },
      select: { qtyAvailable: true, qtyDamaged: true, qtyInCustody: true },
    });
    const quants = await prisma.stockQuant.findMany({
      where: { productId },
      include: { location: { select: { isSellable: true } } },
    });
    const sum = (pick: (q: (typeof quants)[number]) => boolean) =>
      quants.filter(pick).reduce((t, q) => t + Number(q.qtyOnHand), 0);
    return {
      product: {
        available: Number(product.qtyAvailable),
        damaged: Number(product.qtyDamaged),
        custody: Number(product.qtyInCustody),
      },
      quants: {
        available: sum(
          (q) => q.condition === 'AVAILABLE' && q.location.isSellable,
        ),
        damaged: sum((q) => q.condition === 'DAMAGED'),
        custody: sum((q) => q.condition === 'IN_CUSTODY'),
      },
    };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    tokens.almacenista = await signUpAs('almacenista', 'ALMACENISTA');
    tokens.vendedor = await signUpAs('vendedor', 'VENDEDOR');
    const author = await prisma.user.findUniqueOrThrow({
      where: { username: `${s}-almacenista` },
      select: { id: true },
    });

    const [unit, manufacturer, usd] = await Promise.all([
      prisma.unitMeasure.findFirstOrThrow({ select: { id: true } }),
      prisma.manufacturer.findFirstOrThrow({ select: { id: true } }),
      prisma.currency.findUniqueOrThrow({
        where: { code: 'USD' },
        select: { id: true },
      }),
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
    ids.damaged = (
      await prisma.stockLocation.create({
        data: {
          warehouseId: ids.warehouse,
          code: `${s}-D`,
          name: 'Dañados',
          locationType: 'DAMAGED',
          isSellable: false,
        },
      })
    ).id;
    ids.category = (
      await prisma.productCategory.create({
        data: { name: `Recepción ${s}`, slug: `recepcion-${s}` },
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
    const purchase = await prisma.purchase.create({
      data: {
        orderNumber: `OC-${s}`,
        supplierId: ids.supplier,
        currencyId: usd.id,
        status: 'APPROVED',
        subtotalUsd: '45.00',
        totalUsd: '45.00',
        createdBy: author.id,
        purchaseLines: {
          create: [
            {
              productId: ids.product,
              orderedQty: '10',
              unitCostUsd: '4.50',
              subtotalUsd: '45.00',
              subtotalWithTaxUsd: '45.00',
            },
          ],
        },
      },
    });
    ids.purchase = purchase.id;
    ids.purchasePublicId = purchase.publicId;
  }, 120_000);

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
          where: { purchaseId: ids.purchase || -1n },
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
      await prisma.stockQuant.deleteMany({
        where: { productId: ids.product || -1n },
      });
      await prisma.purchaseLine.deleteMany({
        where: { purchaseId: ids.purchase || -1n },
      });
      await prisma.purchase.deleteMany({ where: { id: ids.purchase || -1n } });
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
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSecurity.deleteMany({
        where: { userId: { in: userIds } },
      });
      await deleteUsersWithPartners(prisma, userIds);
    }
    await app?.close();
  }, 120_000);

  it('access: no token, no permission, preview of what is pending', async () => {
    const input = {
      purchaseId: ids.purchasePublicId,
      destLocationId: String(ids.sellable),
      lines: [{ productId: String(ids.product), doneQty: '1' }],
    };
    expect((await errorOf(RECEIVE, { i: input }, false)).code).toBe(
      'UNAUTHENTICATED',
    );
    expect((await errorOf(RECEIVE, { i: input }, tokens.vendedor)).code).toBe(
      'FORBIDDEN',
    );
    expect(
      await errorOf(RECEIVE, { i: { ...input, purchaseId: null } }),
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'purchaseId', reason: 'REQUIRED' },
    });
    const { purchaseReceiptPreview } = await ok(
      `query($p: ID!) { purchaseReceiptPreview(purchasePublicId: $p) { orderedQty receivedQty pendingQty } }`,
      { p: ids.purchasePublicId },
    );
    expect(purchaseReceiptPreview).toEqual([
      { orderedQty: '10', receivedQty: '0', pendingQty: '10' },
    ]);
  });

  it('partial receipt with damaged units: shortage shown, stock of Product matches StockQuant, retry adds once', async () => {
    const input = {
      publicId: receiptId,
      purchaseId: ids.purchasePublicId,
      destLocationId: String(ids.sellable),
      lines: [
        { productId: String(ids.product), doneQty: '5', scannedByCamera: true },
        {
          productId: String(ids.product),
          doneQty: '1',
          condition: 'DAMAGED',
          locationId: String(ids.damaged),
        },
      ],
    };
    expect(
      await errorOf(RECEIVE, {
        i: {
          ...input,
          publicId: undefined,
          lines: [
            {
              productId: String(ids.product),
              doneQty: '1',
              condition: 'DAMAGED',
            },
          ],
        },
      }),
    ).toMatchObject({
      details: { field: 'destLocationId' },
    });
    const { receivePurchase } = await ok(RECEIVE, { i: input });
    expect(receivePurchase.picking).toMatchObject({
      publicId: receiptId,
      pickingType: 'INCOMING_PURCHASE',
      status: 'COMPLETED',
    });
    expect(receivePurchase.picking.pickingNumber).toMatch(/^REC-\d{6,}$/);
    expect(receivePurchase.differences).toEqual([
      {
        productId: String(ids.product),
        orderedQty: '10',
        previouslyReceivedQty: '0',
        receivedNowQty: '6',
        shortageQty: '4',
        excessQty: '0',
      },
    ]);
    const again = await ok(RECEIVE, { i: input });
    expect(again.receivePurchase.picking.id).toBe(receivePurchase.picking.id);

    const stock = await stockOf(ids.product);
    expect(stock.product).toEqual({ available: 5, damaged: 1, custody: 0 });
    expect(stock.quants).toEqual(stock.product);
    // Good units enter at the purchase cost (COSTING_METHOD, AVERAGE by default): the product had none,
    // so its cost becomes 4.50; damaged units open no layer. The retry did not add a second layer.
    const { costUsd } = await prisma.product.findUniqueOrThrow({
      where: { id: ids.product },
      select: { costUsd: true },
    });
    expect(costUsd.toFixed(2)).toBe('4.50');
    const layers = await prisma.stockLayer.findMany({
      where: { productId: ids.product },
    });
    expect(
      layers.map((l) => [l.remainingQty.toString(), l.unitCostUsd.toFixed(2)]),
    ).toEqual([['5', '4.50']]);
    expect(
      (await prisma.purchase.findUniqueOrThrow({ where: { id: ids.purchase } }))
        .status,
    ).toBe('PARTIALLY_RECEIVED');
    const line = await prisma.stockMoveLine.findFirstOrThrow({
      where: {
        stockMove: { pickingId: BigInt(receivePurchase.picking.id) },
        condition: 'AVAILABLE',
      },
    });
    expect(line.scannedByCamera).toBe(true);
  });

  it('receiving the rest sets RECEIVED; more than ordered is rejected; listed among pickings', async () => {
    const base = {
      purchaseId: ids.purchasePublicId,
      destLocationId: String(ids.sellable),
    };
    expect(
      await errorOf(RECEIVE, {
        i: {
          ...base,
          lines: [{ productId: String(ids.product), doneQty: '5' }],
        },
      }),
    ).toMatchObject({ details: { field: 'doneQty' } });
    const { receivePurchase } = await ok(RECEIVE, {
      i: { ...base, lines: [{ productId: String(ids.product), doneQty: '4' }] },
    });
    expect(receivePurchase.differences[0]).toMatchObject({
      previouslyReceivedQty: '6',
      receivedNowQty: '4',
      shortageQty: '0',
    });
    expect(
      (await prisma.purchase.findUniqueOrThrow({ where: { id: ids.purchase } }))
        .status,
    ).toBe('RECEIVED');
    const stock = await stockOf(ids.product);
    expect(stock.product).toEqual({ available: 9, damaged: 1, custody: 0 });
    expect(stock.quants).toEqual(stock.product);
    expect(
      (
        await errorOf(RECEIVE, {
          i: {
            ...base,
            lines: [{ productId: String(ids.product), doneQty: '1' }],
          },
        })
      ).code,
    ).toBe('CONFLICT');
    const { stockPickings } = await ok(
      `{ stockPickings(type: INCOMING_PURCHASE, take: 500) { publicId } }`,
    );
    expect(stockPickings).toContainEqual({ publicId: receiptId });
  });
});
