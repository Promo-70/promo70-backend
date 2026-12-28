import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { TransactionService } from './../src/common/transaction.js';
import { InventoryService } from './../src/inventory/inventory.service.js';
import { ReservationsService } from './../src/orders/reservations.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import {
  deleteUsersWithPartners,
  registerVerifiedUser,
} from './helpers/auth-e2e.helper.js';

// GC-05: online orders with stock reservation, reported payments, release and single stock-out;
// GC-06: order building support; GC-07: fulfillment; GC-08: the customer's order status;
// GC-09: cancellation. On Dev.
describe(
  'Online orders (e2e, GC-05 to GC-09)',
  { timeout: 180_000 },
  () => {
    let app: INestApplication<App>;
    let prisma: PrismaService;
    const s = `gc05${Date.now().toString(36)}`;
    const tokens = { ana: '', beto: '', staff: '' };
    const ids = {
      maker: 0n,
      last: 0n,
      many: 0n,
      warehouse: 0n,
      location: 0n,
      userAna: 0n,
      term: 0n,
      clientCar: '',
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
        await prisma.paymentMethod.findUniqueOrThrow({
          where: { code: 'ZELLE' },
        })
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
          { productId: ids.many, locationId: ids.location, qtyOnHand: '20' },
        ],
      });
      // Product counters (qtyAvailable, qtyReserved) as the inventory keeps them.
      await app
        .get(TransactionService)
        .run((tx) =>
          app.get(InventoryService).refresh(tx, [ids.last, ids.many]),
        );

      tokens.ana = await signUp('ana');
      tokens.beto = await signUp('beto');
      // Warehouse staff: can dispatch (orders.dispatch.*).
      tokens.staff = await signUp('staff');
      const staff = await prisma.user.findUniqueOrThrow({
        where: { username: `${s}-staff` },
      });
      const keeper = await prisma.role.findUniqueOrThrow({
        where: { code: 'ALMACENISTA' },
      });
      await prisma.userRole.create({
        data: { userId: staff.id, roleId: keeper.id },
      });
      await app.get(RbacService).invalidateUser(staff.publicId);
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
        await prisma.stockPicking.deleteMany({
          where: { id: { in: pickings } },
        });
        const payments = (
          await prisma.payment.findMany({
            where: { partnerId: { in: partnerIds } },
            select: { id: true },
          })
        ).map((p) => p.id);
        await prisma.clientCar.deleteMany({
          where: { partnerId: { in: partnerIds } },
        });
        await prisma.paymentPartial.deleteMany({
          where: { paymentId: { in: payments } },
        });
        await prisma.payment.deleteMany({ where: { id: { in: payments } } });
        await prisma.saleLine.deleteMany({ where: { saleId: { in: sales } } });
        await prisma.sale.deleteMany({ where: { id: { in: sales } } });
        if (ids.term) {
          await prisma.paymentTermLine.deleteMany({
            where: { termId: ids.term },
          });
          await prisma.paymentTerm.deleteMany({ where: { id: ids.term } });
        }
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
        await prisma.manufacturer.deleteMany({
          where: { id: ids.maker || -1n },
        });
        await prisma.userRole.deleteMany({
          where: { userId: { in: userIds } },
        });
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
        rows
          .map((r) => r.releaseReason ?? '')
          .sort((a, b) => a.localeCompare(b)),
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

    // ---- GC-06 ----

    it('prices a draft with free units, both currencies and the rate, reserving nothing', async () => {
      const before = await quant(ids.many);
      const free = Number(before.qtyOnHand) - Number(before.qtyReserved);
      const { orderDraft } = await ok(
        `query($i: OrderDraftInput!) { orderDraft(input: $i) {
        lines { productId qty availableQty inStock unitPriceUsd unitPriceVes subtotalVes }
        omittedProductIds totalUsd totalVes rate { value effectiveDate registeredAt } } }`,
        {
          i: {
            lines: [
              { productId: ids.many.toString(), qty: '2' },
              { productId: '999999999', qty: '1' },
            ],
          },
        },
        tokens.ana,
      );
      expect(orderDraft.lines).toEqual([
        expect.objectContaining({
          productId: ids.many.toString(),
          availableQty: String(free),
          inStock: free >= 2,
          unitPriceUsd: '12.50',
        }),
      ]);
      expect(orderDraft.omittedProductIds).toEqual(['999999999']);
      expect(orderDraft.totalUsd).toBe('25.00');
      expect(Number(orderDraft.totalVes)).toBeCloseTo(
        25 * Number(orderDraft.rate.value),
        2,
      );
      expect(orderDraft.rate.effectiveDate).toEqual(expect.any(String));
      expect((await quant(ids.many)).qtyReserved).toEqual(before.qtyReserved);
    });

    it("lists the customer's own purchase history and vehicles only", async () => {
      const history = await ok(
        `{ myPurchaseHistory { productId timesPurchased totalQty lastQty } }`,
        {},
        tokens.ana,
      );
      const ana = await prisma.user.findUniqueOrThrow({
        where: { username: `${s}-ana` },
        select: { partnerId: true },
      });
      // Exactly what Ana bought on confirmed orders, grouped by product.
      const bought = await prisma.saleLine.groupBy({
        by: ['productId'],
        where: { sale: { customerId: ana.partnerId!, status: 'CONFIRMED' } },
        _sum: { qty: true },
      });
      const byKey = (a: string, b: string) => a.localeCompare(b);
      expect(
        history.myPurchaseHistory
          .map(
            (h: { productId: string; totalQty: string }) =>
              `${h.productId}:${Number(h.totalQty)}`,
          )
          .sort(byKey),
      ).toEqual(
        bought.map((b) => `${b.productId}:${Number(b._sum.qty)}`).sort(byKey),
      );

      const car = await prisma.car.findFirst({
        where: { isActive: true },
        select: { id: true },
      });
      if (!car) return;
      ids.clientCar = (
        await prisma.clientCar.create({
          data: { partnerId: ana.partnerId!, carId: car.id, alias: 'e2e' },
        })
      ).publicId;
      const PARTS = `query($c: String!) { myVehicleParts(clientCarPublicId: $c) {
      __typename ... on ProductSearchResult { total } } }`;
      const own = await ok(PARTS, { c: ids.clientCar }, tokens.ana);
      expect(own.myVehicleParts.__typename).toMatch(
        /ProductSearchResult|VariantRequired/,
      );
      const other = await gql(PARTS, { c: ids.clientCar }, tokens.beto);
      expect(other.errors![0].extensions.code).toBe('NOT_FOUND');
    });

    // ---- GC-07 ----

    const SENT = `mutation($p: String!) { markOrderSent(publicId: $p) {
    fulfillmentStatus sentAt sentBy } }`;
    const DELIVERED = `mutation($p: String!, $at: DateTime) {
    markOrderDelivered(publicId: $p, receivedAt: $at) { fulfillmentStatus deliveredAt dueDate } }`;
    const verify = (saleId: string) =>
      prisma.payment.updateMany({
        where: { paymentPartials: { some: { saleId: BigInt(saleId) } } },
        // Finance verification (AF-03) stand-in: pago_estado needs who and when.
        data: {
          status: 'VERIFIED',
          verifiedBy: ids.userAna,
          verifiedAt: new Date(),
        },
      });
    const reportAll = async (order: { publicId: string; totalUsd: string }) =>
      ok(
        PAY,
        {
          i: {
            publicId: randomUUID(),
            orderPublicId: order.publicId,
            paymentMethodId: zelle,
            referenceNumber: `Z-${order.publicId.slice(-4)}`,
            amountOriginal: Number(order.totalUsd).toFixed(2),
            receiptImageUrl: 'https://files.example.test/z.jpg',
          },
        },
        tokens.ana,
      );

    it('dispatch needs permission and a verified payment; then sent and delivered once', async () => {
      const order = (
        await ok(
          PLACE,
          place([{ productId: ids.many, qty: '1' }], {
            deliveryType: 'DELIVERY',
            deliveryAddress: 'Calle 5, Maracay',
            authorizedReceiver: 'Ana Pérez',
          }),
          tokens.ana,
        )
      ).placeOrder;

      const customer = await gql(SENT, { p: order.publicId }, tokens.ana);
      expect(customer.errors![0].extensions.code).toBe('FORBIDDEN');

      const unpaid = await gql(SENT, { p: order.publicId }, tokens.staff);
      expect(unpaid.errors![0].extensions).toMatchObject({ code: 'CONFLICT' });

      // Not sent yet: a delivery order cannot be delivered.
      const skipped = await gql(DELIVERED, { p: order.publicId }, tokens.staff);
      expect(skipped.errors![0].extensions).toMatchObject({
        code: 'CONFLICT',
        details: { from: 'RECEIVED', to: 'DELIVERED' },
      });

      await reportAll(order);
      await verify(order.id);
      const onHand = Number((await quant(ids.many)).qtyOnHand);
      // Two dispatchers at once: one change, one stock-out, both see SENT.
      const both = await Promise.all([
        gql(SENT, { p: order.publicId }, tokens.staff),
        gql(SENT, { p: order.publicId }, tokens.staff),
      ]);
      for (const b of both) {
        expect(b.errors).toBeUndefined();
        expect(b.data!.markOrderSent.fulfillmentStatus).toBe('SENT');
      }
      expect(both[0].data!.markOrderSent.sentAt).toBe(
        both[1].data!.markOrderSent.sentAt,
      );
      expect(Number((await quant(ids.many)).qtyOnHand)).toBe(onHand - 1);
      expect(
        await prisma.stockPicking.count({
          where: { saleId: BigInt(order.id) },
        }),
      ).toBe(1);

      const delivered = (
        await ok(DELIVERED, { p: order.publicId }, tokens.staff)
      ).markOrderDelivered;
      expect(delivered).toMatchObject({
        fulfillmentStatus: 'DELIVERED',
        dueDate: null,
      });
      const queue = await ok(
        `{ ordersToDispatch(status: "DELIVERED") { publicId } }`,
        {},
        tokens.staff,
      );
      expect(queue.ordersToDispatch).toEqual(
        expect.arrayContaining([{ publicId: order.publicId }]),
      );
    });

    const MY_ORDER = `query($p: String!) { myOrder(publicId: $p) {
    publicId status receivedAt sentAt deliveredAt cancelReason paymentStatus
    timeline { status at } lines { productId name qty unitPriceUsd }
    payments { status rejectionReason } } }`;

    it('GC-08: the customer sees their order status with dates; another customer cannot', async () => {
      const order = (
        await ok(
          PLACE,
          place([{ productId: ids.many, qty: '1' }], {
            deliveryType: 'DELIVERY',
            deliveryAddress: 'Calle 9, Maracay',
            authorizedReceiver: 'Ana Pérez',
          }),
          tokens.ana,
        )
      ).placeOrder;

      const before = (await ok(MY_ORDER, { p: order.publicId }, tokens.ana))
        .myOrder;
      expect(before).toMatchObject({
        status: 'RECEIVED',
        sentAt: null,
        paymentStatus: 'NONE',
      });
      expect(before.timeline.map((e: { status: string }) => e.status)).toEqual([
        'RECEIVED',
      ]);
      expect(before.lines).toEqual([
        expect.objectContaining({ productId: ids.many.toString(), qty: '1' }),
      ]);

      const foreign = await gql(MY_ORDER, { p: order.publicId }, tokens.beto);
      expect(foreign.errors![0].extensions.code).toBe('NOT_FOUND');
      const betoList = await ok(`{ myOrders { publicId } }`, {}, tokens.beto);
      expect(betoList.myOrders).not.toEqual(
        expect.arrayContaining([{ publicId: order.publicId }]),
      );

      await reportAll(order);
      expect(
        (await ok(MY_ORDER, { p: order.publicId }, tokens.ana)).myOrder
          .paymentStatus,
      ).toBe('REPORTED');
      await verify(order.id);
      await ok(SENT, { p: order.publicId }, tokens.staff);

      const after = (await ok(MY_ORDER, { p: order.publicId }, tokens.ana))
        .myOrder;
      expect(after.status).toBe('SENT');
      expect(after.paymentStatus).toBe('VERIFIED');
      expect(after.sentAt).not.toBeNull();
      expect(after.timeline.map((e: { status: string }) => e.status)).toEqual([
        'RECEIVED',
        'SENT',
      ]);

      const sent = await ok(
        `{ myOrders(status: "SENT") { publicId status } myOrdersCount(status: "SENT") }`,
        {},
        tokens.ana,
      );
      expect(sent.myOrders).toEqual(
        expect.arrayContaining([{ publicId: order.publicId, status: 'SENT' }]),
      );
      expect(sent.myOrdersCount).toBeGreaterThanOrEqual(1);
      const bad = await gql(`{ myOrders(status: "LOST") { publicId } }`, {}, tokens.ana);
      expect(bad.errors![0].extensions).toMatchObject({
        code: 'VAL-001',
        details: { field: 'status', reason: 'INVALID' },
      });
    });

    it('GC-09: the customer cancels an unverified order; the business needs a reason; a verified one is refused', async () => {
      const CANCEL_MINE = `mutation($p: String!) { cancelMyOrder(publicId: $p) {
      status cancelReason cancelledAt paymentStatus payments { status rejectionReason } } }`;
      const CANCEL_BIZ = `mutation($p: String!, $r: String) { cancelOrderByBusiness(publicId: $p, reason: $r) {
      status fulfillmentStatus cancelReason cancelledBy } }`;
      // Free units: on hand (qtyAvailable) minus reserved.
      const available = async () => {
        const p = await prisma.product.findUniqueOrThrow({
          where: { id: ids.many },
          select: { qtyAvailable: true, qtyReserved: true },
        });
        return p.qtyAvailable.minus(p.qtyReserved).toString();
      };

      // The customer, with a reported (not verified) payment.
      const before = await available();
      const mine = (
        await ok(PLACE, place([{ productId: ids.many, qty: '2' }]), tokens.ana)
      ).placeOrder;
      expect(Number(await available())).toBe(Number(before) - 2);
      await reportAll(mine);
      const foreign = await gql(CANCEL_MINE, { p: mine.publicId }, tokens.beto);
      expect(foreign.errors![0].extensions.code).toBe('NOT_FOUND');
      const cancelled = (await ok(CANCEL_MINE, { p: mine.publicId }, tokens.ana))
        .cancelMyOrder;
      expect(cancelled).toMatchObject({
        status: 'CANCELLED',
        paymentStatus: 'REJECTED',
        payments: [{ status: 'REJECTED', rejectionReason: 'Pedido cancelado' }],
      });
      expect(cancelled.cancelReason).toBeTruthy();
      expect(await available()).toBe(before);
      // Twice: same answer, units given back once.
      await ok(CANCEL_MINE, { p: mine.publicId }, tokens.ana);
      expect(await available()).toBe(before);
      expect(
        await prisma.auditLog.count({
          where: { entityName: 'Sale', entityPublicId: mine.publicId, action: 'CANCEL' },
        }),
      ).toBe(1);

      // A verified payment: the customer is sent to the business.
      const paid = (
        await ok(PLACE, place([{ productId: ids.many, qty: '1' }]), tokens.ana)
      ).placeOrder;
      await reportAll(paid);
      await verify(paid.id);
      const refused = await gql(CANCEL_MINE, { p: paid.publicId }, tokens.ana);
      expect(refused.errors![0].extensions.code).toBe('CONFLICT');
      expect(refused.errors![0].message).toMatch(/anulación|void/i);

      // The business: permission and reason required; the customer sees the reason.
      const order = (
        await ok(PLACE, place([{ productId: ids.many, qty: '1' }]), tokens.ana)
      ).placeOrder;
      const denied = await gql(CANCEL_BIZ, { p: order.publicId, r: 'x' }, tokens.staff);
      expect(denied.errors![0].extensions.code).toBe('FORBIDDEN');
      const boss = await signUp('boss');
      const bossUser = await prisma.user.findUniqueOrThrow({
        where: { username: `${s}-boss` },
      });
      const manager = await prisma.role.findUniqueOrThrow({
        where: { code: 'GERENTE' },
      });
      await prisma.userRole.create({
        data: { userId: bossUser.id, roleId: manager.id },
      });
      await app.get(RbacService).invalidateUser(bossUser.publicId);
      const noReason = await gql(CANCEL_BIZ, { p: order.publicId, r: ' ' }, boss);
      expect(noReason.errors![0].extensions).toMatchObject({
        code: 'VAL-001',
        details: { field: 'reason', reason: 'REQUIRED' },
      });
      const byBiz = (
        await ok(CANCEL_BIZ, { p: order.publicId, r: 'Sin existencias del proveedor' }, boss)
      ).cancelOrderByBusiness;
      expect(byBiz).toMatchObject({
        status: 'CANCELLED',
        fulfillmentStatus: 'CANCELLED',
        cancelReason: 'Sin existencias del proveedor',
      });
      const seen = (await ok(MY_ORDER, { p: order.publicId }, tokens.ana)).myOrder;
      expect(seen).toMatchObject({
        status: 'CANCELLED',
        cancelReason: 'Sin existencias del proveedor',
      });
    });

    it('a credit pickup order is handed over at the store and gets its due date from the confirmation', async () => {
      const order = (
        await ok(PLACE, place([{ productId: ids.many, qty: '1' }]), tokens.ana)
      ).placeOrder;
      ids.term = (
        await prisma.paymentTerm.create({
          data: {
            name: `${s} crédito 15`,
            paymentTermLines: {
              create: [
                { percent: '50', daysDue: 7 },
                { percent: '50', daysDue: 15 },
              ],
            },
          },
        })
      ).id;
      await prisma.sale.update({
        where: { id: BigInt(order.id) },
        data: { isCreditSale: true, paymentTermId: ids.term },
      });
      // The credit term runs from the confirmation day in Caracas, not from the delivery (AF-01).
      const at = new Date(Date.now() - 2 * 3_600_000);
      const { confirmedAt } = await prisma.sale.findUniqueOrThrow({
        where: { id: BigInt(order.id) },
        select: { confirmedAt: true },
      });
      const local = new Date(confirmedAt!.getTime() - 4 * 3_600_000);
      const due = new Date(
        Date.UTC(
          local.getUTCFullYear(),
          local.getUTCMonth(),
          local.getUTCDate() + 15,
        ),
      );
      const delivered = (
        await ok(
          DELIVERED,
          { p: order.publicId, at: at.toISOString() },
          tokens.staff,
        )
      ).markOrderDelivered;
      expect(delivered).toMatchObject({
        fulfillmentStatus: 'DELIVERED',
        deliveredAt: at.toISOString(),
        dueDate: due.toISOString(),
      });
      const reservation = await prisma.stockReservation.findFirstOrThrow({
        where: { saleId: BigInt(order.id) },
      });
      expect(reservation.status).toBe('CONSUMED');
    });
  },
);
