import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { TransactionService } from './../src/common/transaction.js';
import { ReservationsService } from './../src/orders/reservations.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import {
  deleteUsersWithPartners,
  registerVerifiedUser,
} from './helpers/auth-e2e.helper.js';

// GC-05: online orders with stock reservation, reported payments, release and single stock-out, on Dev.
describe('Online orders (e2e, GC-05)', { timeout: 180_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `gc05${Date.now().toString(36)}`;
  const tokens = { ana: '', beto: '' };
  const ids = {
    maker: 0n,
    last: 0n,
    many: 0n,
    warehouse: 0n,
    location: 0n,
    userAna: 0n,
  };
  let zelle = '';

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

  const PLACE = `mutation($i: PlaceOrderInput!) { placeOrder(input: $i) {
    id publicId orderNumber status fulfillmentStatus deliveryType totalUsd exchangeRateVes
    saleLines { productId qty unitPriceUsd } stockReservations { status qty expiresAt } } }`;
  const PAY = `mutation($i: ReportPaymentInput!) { reportPayment(input: $i) { publicId status amountUsdEquivalent receiptImageUrl } }`;
  const place = (
    lines: Array<{ productId: bigint; qty: string }>,
    extra: Record<string, unknown> = {},
  ) => ({
    i: {
      publicId: randomUUID(),
      lines: lines.map((l) => ({
        productId: l.productId.toString(),
        qty: l.qty,
      })),
      ...extra,
    },
  });
  const quant = (productId: bigint) =>
    prisma.stockQuant.findFirstOrThrow({
      where: { productId, locationId: ids.location },
      select: { qtyOnHand: true, qtyReserved: true },
    });

  async function signUp(name: string) {
    const username = `${s}-${name}`;
    const signed = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: `Cliente ${name}`,
      password: 'clave-de-prueba-1',
    });
    return signed.accessToken;
  }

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
    zelle = (
      await prisma.paymentMethod.findUniqueOrThrow({ where: { code: 'ZELLE' } })
    ).id.toString();
    ids.maker = (
      await prisma.manufacturer.create({ data: { name: `${s}-maker` } })
    ).id;
    const product = (sku: string, price: string) =>
      prisma.product.create({
        data: {
          internalSku: `${s.toUpperCase()}-${sku}`,
          oemCode: 'OEM-GC05',
          name: `Repuesto ${sku}`,
          categoryId: category.id,
          unitMeasureId: unit.id,
          manufacturerId: ids.maker,
          priceUsd: price,
          costUsd: '4.00',
        },
      });
    ids.last = (await product('LAST', '20.00')).id;
    ids.many = (await product('MANY', '12.50')).id;
    ids.warehouse = (
      await prisma.warehouse.create({
        data: { code: s.toUpperCase().slice(0, 20), name: 'Almacén e2e' },
      })
    ).id;
    ids.location = (
      await prisma.stockLocation.create({
        data: {
          warehouseId: ids.warehouse,
          code: `${s}-A`,
          name: 'Estante e2e',
          locationType: 'INTERNAL',
        },
      })
    ).id;
    await prisma.stockQuant.createMany({
      data: [
        { productId: ids.last, locationId: ids.location, qtyOnHand: '1' },
        { productId: ids.many, locationId: ids.location, qtyOnHand: '10' },
      ],
    });

    tokens.ana = await signUp('ana');
    tokens.beto = await signUp('beto');
    ids.userAna = (
      await prisma.user.findUniqueOrThrow({ where: { username: `${s}-ana` } })
    ).id;
  }, 180_000);

  afterAll(async () => {
    if (prisma) {
      const users = await prisma.user.findMany({
        where: { username: { startsWith: `${s}-` } },
        select: { id: true, partnerId: true },
      });
      const userIds = users.map((u) => u.id);
      const partnerIds = users.flatMap((u) =>
        u.partnerId ? [u.partnerId] : [],
      );
      const sales = (
        await prisma.sale.findMany({
          where: { customerId: { in: partnerIds } },
          select: { id: true },
        })
      ).map((x) => x.id);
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
      await prisma.stockReservation.deleteMany({
        where: { saleId: { in: sales } },
      });
      await prisma.stockMoveLine.deleteMany({
        where: { stockMoveId: { in: moves } },
      });
      await prisma.stockMove.deleteMany({ where: { id: { in: moves } } });
      await prisma.stockPicking.deleteMany({ where: { id: { in: pickings } } });
      const payments = (
        await prisma.payment.findMany({
          where: { partnerId: { in: partnerIds } },
          select: { id: true },
        })
      ).map((p) => p.id);
      await prisma.paymentPartial.deleteMany({
        where: { paymentId: { in: payments } },
      });
      await prisma.payment.deleteMany({ where: { id: { in: payments } } });
      await prisma.saleLine.deleteMany({ where: { saleId: { in: sales } } });
      await prisma.sale.deleteMany({ where: { id: { in: sales } } });
      await prisma.stockQuant.deleteMany({
        where: { productId: { in: [ids.last, ids.many] } },
      });
      await prisma.stockLocation.deleteMany({
        where: { warehouseId: ids.warehouse || -1n },
      });
      await prisma.warehouse.deleteMany({
        where: { id: ids.warehouse || -1n },
      });
      await prisma.product.deleteMany({
        where: { id: { in: [ids.last, ids.many] } },
      });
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

  it('two simultaneous orders for the last unit: only one reserves it', async () => {
    const [a, b] = await Promise.all([
      gql(PLACE, place([{ productId: ids.last, qty: '1' }]), tokens.ana),
      gql(PLACE, place([{ productId: ids.last, qty: '1' }]), tokens.beto),
    ]);
    const won = [a, b].filter((x) => !x.errors);
    const lost = [a, b].filter((x) => x.errors);
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    expect(lost[0].errors![0].extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'lines.0.qty' },
    });
    expect(won[0].data!.placeOrder).toMatchObject({
      status: 'CONFIRMED',
      fulfillmentStatus: 'RECEIVED',
    });
    expect((await quant(ids.last)).qtyReserved.toString()).toBe('1');
  });

  it('registers once with frozen prices; delivery needs address and receiver', async () => {
    const missing = await gql(
      PLACE,
      place([{ productId: ids.many, qty: '1' }], {
        deliveryType: 'DELIVERY',
        authorizedReceiver: 'Ana',
      }),
      tokens.ana,
    );
    expect(missing.errors![0].extensions).toMatchObject({
      code: 'VAL-001',
      details: { field: 'deliveryAddress', reason: 'REQUIRED' },
    });

    const vars = place([{ productId: ids.many, qty: '2' }], {
      deliveryType: 'DELIVERY',
      deliveryAddress: 'Av. Bolívar 10, Valencia',
      authorizedReceiver: 'Ana Pérez',
    });
    const order = (await ok(PLACE, vars, tokens.ana)).placeOrder;
    expect(order).toMatchObject({
      deliveryType: 'DELIVERY',
      totalUsd: '25',
      saleLines: [{ qty: '2', unitPriceUsd: '12.5' }],
    });
    expect(order.stockReservations).toEqual([
      expect.objectContaining({ status: 'ACTIVE', qty: '2' }),
    ]);
    const again = (await ok(PLACE, vars, tokens.ana)).placeOrder;
    expect(again.orderNumber).toBe(order.orderNumber);
    expect((await quant(ids.many)).qtyReserved.toString()).toBe('2');

    // Someone else cannot see it.
    const hidden = await gql(
      `query($p: String!) { order(publicId: $p) { id } }`,
      { p: order.publicId },
      tokens.beto,
    );
    expect(hidden.errors![0].extensions.code).toBe('NOT_FOUND');

    // The receipt leaves the payment reported; the order is not paid.
    const payment = (
      await ok(
        PAY,
        {
          i: {
            publicId: randomUUID(),
            orderPublicId: order.publicId,
            paymentMethodId: zelle,
            referenceNumber: 'Z-1',
            amountOriginal: '25.00',
            receiptImageUrl: 'https://files.example.test/z1.jpg',
          },
        },
        tokens.ana,
      )
    ).reportPayment;
    expect(payment).toMatchObject({
      status: 'REPORTED',
      amountUsdEquivalent: '25',
    });
    const listed = await ok(
      `query($p: String!) { orderPayments(publicId: $p) { status } }`,
      { p: order.publicId },
      tokens.ana,
    );
    expect(listed.orderPayments).toEqual([{ status: 'REPORTED' }]);
  });

  it('a rejected receipt or the end of the reservation time gives the units back', async () => {
    const reservations = app.get(ReservationsService);
    const transactions = app.get(TransactionService);
    const rejected = (
      await ok(PLACE, place([{ productId: ids.many, qty: '3' }]), tokens.beto)
    ).placeOrder;
    const reservedBefore = (await quant(ids.many)).qtyReserved.toString();
    await transactions.run((tx) =>
      reservations.release(tx, BigInt(rejected.id), 'PAYMENT_REJECTED', {
        userId: ids.userAna,
        traceId: 'e2e',
      }),
    );
    expect(Number((await quant(ids.many)).qtyReserved)).toBe(
      Number(reservedBefore) - 3,
    );

    const expired = (
      await ok(PLACE, place([{ productId: ids.many, qty: '1' }]), tokens.beto)
    ).placeOrder;
    await prisma.stockReservation.updateMany({
      where: { saleId: BigInt(expired.id) },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const before = Number((await quant(ids.many)).qtyReserved);
    expect(await reservations.releaseExpired()).toBeGreaterThanOrEqual(1);
    expect(Number((await quant(ids.many)).qtyReserved)).toBe(before - 1);
    const rows = await prisma.stockReservation.findMany({
      where: { saleId: { in: [BigInt(rejected.id), BigInt(expired.id)] } },
    });
    expect(
      rows.map((r) => r.releaseReason ?? '').sort((a, b) => a.localeCompare(b)),
    ).toEqual(['EXPIRED', 'PAYMENT_REJECTED']);
  });

  it('the verified order consumes its reservation into a single stock-out', async () => {
    const reservations = app.get(ReservationsService);
    const transactions = app.get(TransactionService);
    const order = (
      await ok(PLACE, place([{ productId: ids.many, qty: '4' }]), tokens.ana)
    ).placeOrder;
    const before = await quant(ids.many);
    const consume = () =>
      transactions.run((tx) =>
        reservations.consume(tx, BigInt(order.id), {
          userId: ids.userAna,
          traceId: 'e2e',
        }),
      );
    const moveIds = await consume();
    expect(moveIds).toHaveLength(1);
    const after = await quant(ids.many);
    expect(Number(after.qtyOnHand)).toBe(Number(before.qtyOnHand) - 4);
    expect(Number(after.qtyReserved)).toBe(Number(before.qtyReserved) - 4);
    await expect(consume()).rejects.toMatchObject({
      extensions: { code: 'CONFLICT' },
    });
    expect(
      await prisma.stockPicking.count({
        where: { saleId: BigInt(order.id), pickingType: 'OUTGOING_SALE' },
      }),
    ).toBe(1);
    const reservation = await prisma.stockReservation.findFirstOrThrow({
      where: { saleId: BigInt(order.id) },
    });
    expect(reservation).toMatchObject({
      status: 'CONSUMED',
      consumedMoveId: moveIds[0],
    });
  });
});
