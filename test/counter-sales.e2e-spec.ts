import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { TransactionService } from './../src/common/transaction.js';
import { Prisma } from './../src/generated/prisma/client.js';
import { InventoryService } from './../src/inventory/inventory.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import {
  deleteUsersWithPartners,
  registerVerifiedUser,
} from './helpers/auth-e2e.helper.js';

// GC-03: counter sales with several payments, exact totals, single stock-out and FC receipt, on Dev.
describe('Counter sales (e2e, GC-03)', { timeout: 180_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `gc03${Date.now().toString(36)}`;
  const tokens = { ana: '', vendedor: '', cajero: '' };
  const ids = {
    maker: 0n,
    product: 0n,
    warehouses: [] as bigint[],
    posShelf: 0n,
    otherShelf: 0n,
    pos: 0n,
    session: 0n,
    customer: 0n,
  };
  const methods = { usd: '', movil: '' };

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

  async function signUp(name: string, roleCode?: string) {
    const username = `${s}-${name}`;
    const signed = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: `Usuario ${name}`,
      password: 'clave-de-prueba-1',
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { username },
      select: { id: true, publicId: true, partnerId: true },
    });
    if (roleCode) {
      const role = await prisma.role.findUniqueOrThrow({
        where: { code: roleCode },
      });
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      await app.get(RbacService).invalidateUser(user.publicId);
    }
    return { token: signed.accessToken, user };
  }

  const CREATE = `mutation($i: CreateCounterOrderInput!) { createCounterOrder(input: $i) {
    id publicId orderNumber status channel totalUsd totalVes exchangeRateVes
    saleLines { qty unitPriceUsd unitPriceVes subtotalUsd subtotalVes } } }`;
  const PAY = `mutation($i: RegisterOrderPaymentInput!) { registerOrderPayment(input: $i) {
    publicId status amountOriginal amountUsdEquivalent exchangeRateVes } }`;
  const CONFIRM = `mutation($p: String!) { confirmCounterOrder(publicId: $p) {
    status fulfillmentStatus confirmedAt totalUsd totalVes exchangeRateVes
    saleLines { unitPriceUsd unitPriceVes } } }`;
  const create = (qty: string) => ({
    i: {
      publicId: randomUUID(),
      customerId: ids.customer.toString(),
      posSessionId: ids.session.toString(),
      lines: [{ productId: ids.product.toString(), qty }],
    },
  });
  const pay = (
    orderPublicId: string,
    paymentMethodId: string,
    amountOriginal: string,
    referenceNumber?: string,
  ) => ({
    i: {
      publicId: randomUUID(),
      orderPublicId,
      paymentMethodId,
      amountOriginal,
      referenceNumber,
    },
  });
  const onHand = async (locationId: bigint) =>
    Number(
      (
        await prisma.stockQuant.findFirstOrThrow({
          where: { productId: ids.product, locationId },
        })
      ).qtyOnHand,
    );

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
    for (const code of ['USD', 'VES']) {
      const method = await prisma.paymentMethod.findUniqueOrThrow({
        where: { code: code === 'USD' ? 'CASH_USD' : 'PAGO_MOVIL' },
      });
      methods[code === 'USD' ? 'usd' : 'movil'] = method.id.toString();
    }
    ids.maker = (
      await prisma.manufacturer.create({ data: { name: `${s}-maker` } })
    ).id;
    ids.product = (
      await prisma.product.create({
        data: {
          internalSku: `${s.toUpperCase()}-1`,
          oemCode: 'OEM-GC03',
          name: 'Amortiguador',
          categoryId: category.id,
          unitMeasureId: unit.id,
          manufacturerId: ids.maker,
          priceUsd: '12.50',
          costUsd: '6.00',
        },
      })
    ).id;
    // The POS warehouse has 3 units; another warehouse has 5 that the counter never sells.
    for (const [i, qty] of ['3', '5'].entries()) {
      const warehouse = await prisma.warehouse.create({
        data: {
          code: `${s.toUpperCase().slice(0, 18)}${i}`,
          name: 'Almacén e2e',
        },
      });
      ids.warehouses.push(warehouse.id);
      const shelf = await prisma.stockLocation.create({
        data: {
          warehouseId: warehouse.id,
          code: `${s}-${i}`,
          name: 'Estante e2e',
          locationType: 'INTERNAL',
        },
      });
      await prisma.stockQuant.create({
        data: { productId: ids.product, locationId: shelf.id, qtyOnHand: qty },
      });
      if (i === 0) ids.posShelf = shelf.id;
      else ids.otherShelf = shelf.id;
    }
    await app
      .get(TransactionService)
      .run((tx) => app.get(InventoryService).refresh(tx, [ids.product]));

    const ana = await signUp('ana');
    tokens.ana = ana.token;
    ids.customer = ana.user.partnerId!;
    tokens.vendedor = (await signUp('vendedor', 'VENDEDOR')).token;
    const cajero = await signUp('cajero', 'CAJERO');
    tokens.cajero = cajero.token;
    ids.pos = (
      await prisma.pOS.create({
        data: {
          code: s.toUpperCase().slice(0, 30),
          name: 'Caja e2e',
          warehouseId: ids.warehouses[0],
        },
      })
    ).id;
    ids.session = (
      await prisma.pOSSession.create({
        data: { posId: ids.pos, cashierId: cajero.user.id },
      })
    ).id;
  }, 180_000);

  afterAll(async () => {
    if (prisma) {
      const users = await prisma.user.findMany({
        where: { username: { startsWith: `${s}-` } },
        select: { id: true },
      });
      const userIds = users.map((u) => u.id);
      const sales = (
        await prisma.sale.findMany({
          where: { posSessionId: ids.session || -1n },
          select: { id: true },
        })
      ).map((x) => x.id);
      const invoices = (
        await prisma.invoice.findMany({
          where: { saleId: { in: sales } },
          select: { id: true },
        })
      ).map((i) => i.id);
      const payments = (
        await prisma.payment.findMany({
          where: { posSessionId: ids.session || -1n },
          select: { id: true },
        })
      ).map((p) => p.id);
      const pickings = (
        await prisma.stockPicking.findMany({
          where: { saleId: { in: sales } },
          select: { id: true },
        })
      ).map((p) => p.id);
      const moves = (
        await prisma.stockMove.findMany({
          where: { pickingId: { in: pickings } },
          select: { id: true },
        })
      ).map((m) => m.id);
      await prisma.paymentPartial.deleteMany({
        where: { paymentId: { in: payments } },
      });
      await prisma.payment.deleteMany({ where: { id: { in: payments } } });
      await prisma.invoiceLine.deleteMany({
        where: { invoiceId: { in: invoices } },
      });
      await prisma.invoice.deleteMany({ where: { id: { in: invoices } } });
      await prisma.stockMoveLine.deleteMany({
        where: { stockMoveId: { in: moves } },
      });
      await prisma.stockMove.deleteMany({ where: { id: { in: moves } } });
      await prisma.stockPicking.deleteMany({ where: { id: { in: pickings } } });
      await prisma.saleLine.deleteMany({ where: { saleId: { in: sales } } });
      await prisma.sale.deleteMany({ where: { id: { in: sales } } });
      await prisma.pOSSession.deleteMany({ where: { id: ids.session || -1n } });
      await prisma.pOS.deleteMany({ where: { id: ids.pos || -1n } });
      await prisma.stockQuant.deleteMany({
        where: { productId: ids.product || -1n },
      });
      await prisma.stockLocation.deleteMany({
        where: { warehouseId: { in: ids.warehouses } },
      });
      await prisma.warehouse.deleteMany({
        where: { id: { in: ids.warehouses } },
      });
      await prisma.product.deleteMany({ where: { id: ids.product || -1n } });
      await prisma.manufacturer.deleteMany({ where: { id: ids.maker || -1n } });
      await prisma.auditLog.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSecurity.deleteMany({
        where: { userId: { in: userIds } },
      });
      await deleteUsersWithPartners(prisma, userIds);
    }
    await app?.close();
  }, 180_000);

  it('a mixed exact payment confirms once: stock out of the POS warehouse and the FC receipt', async () => {
    const order = (await ok(CREATE, create('2'), tokens.vendedor))
      .createCounterOrder;
    expect(order).toMatchObject({
      status: 'QUOTATION',
      channel: 'COUNTER',
      totalUsd: '25',
    });
    // Only the cashier collects and confirms.
    const seller = await gql(
      PAY,
      pay(order.publicId, methods.usd, '10.00'),
      tokens.vendedor,
    );
    expect(seller.errors![0].extensions.code).toBe('FORBIDDEN');
    expect(
      (await gql(CONFIRM, { p: order.publicId }, tokens.vendedor)).errors![0]
        .extensions.code,
    ).toBe('FORBIDDEN');

    const usd = (
      await ok(PAY, pay(order.publicId, methods.usd, '10.00'), tokens.cajero)
    ).registerOrderPayment;
    expect(usd).toMatchObject({
      status: 'VERIFIED',
      amountUsdEquivalent: '10',
    });

    // Not enough yet: nothing confirmed, stock untouched.
    const short = await gql(CONFIRM, { p: order.publicId }, tokens.cajero);
    expect(short.errors![0].extensions).toMatchObject({
      code: 'VAL-001',
      details: { field: 'payments', totalUsd: '25.00', paidUsd: '10.00' },
    });
    expect(await onHand(ids.posShelf)).toBe(3);

    // Pago móvil needs its reference; the rest in bolívares at the rate of the day.
    const ves = new Prisma.Decimal(15)
      .mul(order.exchangeRateVes)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      .toFixed(2);
    const noRef = await gql(
      PAY,
      pay(order.publicId, methods.movil, ves),
      tokens.cajero,
    );
    expect(noRef.errors![0].extensions).toMatchObject({
      code: 'VAL-001',
      details: { field: 'referenceNumber', reason: 'REQUIRED' },
    });
    const bs = (
      await ok(
        PAY,
        pay(order.publicId, methods.movil, ves, 'PM-0001'),
        tokens.cajero,
      )
    ).registerOrderPayment;
    expect(bs.amountUsdEquivalent).toBe('15');
    expect(bs.exchangeRateVes).toBe(order.exchangeRateVes);

    // Two confirmations at once: one stock-out, one receipt.
    const both = await Promise.all([
      gql(CONFIRM, { p: order.publicId }, tokens.cajero),
      gql(CONFIRM, { p: order.publicId }, tokens.cajero),
    ]);
    for (const b of both) {
      expect(b.errors).toBeUndefined();
      expect(b.data!.confirmCounterOrder).toMatchObject({
        status: 'CONFIRMED',
        fulfillmentStatus: 'DELIVERED',
        totalUsd: '25',
        totalVes: order.totalVes,
        exchangeRateVes: order.exchangeRateVes,
      });
    }
    expect(await onHand(ids.posShelf)).toBe(1);
    expect(await onHand(ids.otherShelf)).toBe(5);
    expect(
      await prisma.stockPicking.count({
        where: { saleId: BigInt(order.id), pickingType: 'OUTGOING_SALE' },
      }),
    ).toBe(1);
    const invoices = (
      await ok(
        `query($p: String!) { salesOrderInvoices(publicId: $p) { documentNumber type totalUsd totalVes } }`,
        { p: order.publicId },
        tokens.cajero,
      )
    ).salesOrderInvoices;
    expect(invoices).toEqual([
      expect.objectContaining({ type: 'FC', totalUsd: '25' }),
    ]);
    expect(invoices[0].documentNumber).toMatch(/^FC-\d{6,}$/);

    // Later it keeps prices, amounts and rate.
    const later = (
      await ok(
        `query($p: String!) { salesOrder(publicId: $p) { status exchangeRateVes saleLines { unitPriceUsd unitPriceVes } } }`,
        { p: order.publicId },
        tokens.vendedor,
      )
    ).salesOrder;
    expect(later).toEqual({
      status: 'CONFIRMED',
      exchangeRateVes: order.exchangeRateVes,
      saleLines: [
        {
          unitPriceUsd: order.saleLines[0].unitPriceUsd,
          unitPriceVes: order.saleLines[0].unitPriceVes,
        },
      ],
    });
  });

  it('a line above the POS warehouse stock is named and nothing changes', async () => {
    // 2 left at the POS warehouse (or 3 if run alone); the other warehouse does not count.
    const order = (await ok(CREATE, create('4'), tokens.vendedor))
      .createCounterOrder;
    await ok(PAY, pay(order.publicId, methods.usd, '50.00'), tokens.cajero);
    const before = await onHand(ids.posShelf);
    const failed = await gql(CONFIRM, { p: order.publicId }, tokens.cajero);
    expect(failed.errors![0].extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'lines.0.qty' },
    });
    expect(await onHand(ids.posShelf)).toBe(before);
    const still = (
      await ok(
        `query($p: String!) { salesOrder(publicId: $p) { status } }`,
        { p: order.publicId },
        tokens.cajero,
      )
    ).salesOrder;
    expect(still.status).toBe('QUOTATION');
    // A counter draft is not a quotation for the customer.
    const asQuote = await gql(
      `query($p: String!) { quote(publicId: $p) { id } }`,
      { p: order.publicId },
      tokens.ana,
    );
    expect(asQuote.errors![0].extensions.code).toBe('NOT_FOUND');
  });
});
