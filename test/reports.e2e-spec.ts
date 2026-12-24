import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser } from './helpers/auth-e2e.helper.js';

describe('Administrative Period Reports & Customer Receipt (AF-06 e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);
  const createdUserIds: bigint[] = [];

  let managerToken = '';
  let vendorToken = '';
  let customerToken = '';
  let otherCustomerToken = '';
  let customerPartnerId = 0n;
  let customerPartnerPublicId = '';
  let paymentTermId = 0n;
  let paymentTermPublicId = '';
  let posSessionId = 0n;
  let productId = 0n;
  let productPriceUsd = 0;

  const gql = (query: string, variables: Record<string, unknown> = {}, bearer?: string) => {
    let req = request(app.getHttpServer()).post('/graphql').send({ query, variables });
    if (bearer) req = req.set('Authorization', `Bearer ${bearer}`);
    return req;
  };

  async function createUser(username: string, roleCode?: string) {
    const signed = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: username,
      password: 'clave-de-prueba-1',
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { username },
      select: { id: true, publicId: true, partnerId: true },
    });
    createdUserIds.push(user.id);
    if (roleCode) {
      const role = await prisma.role.findUniqueOrThrow({
        where: { code: roleCode },
        select: { id: true },
      });
      await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
      await app.get(RbacService).invalidateUser(user.publicId);
    }
    return { token: signed.accessToken, id: user.id, partnerId: user.partnerId! };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const mgr = await createUser(`rep-ger-${s}`, 'GERENTE');
    const ven = await createUser(`rep-ven-${s}`, 'VENDEDOR');
    const cli = await createUser(`rep-cli-${s}`);
    const oth = await createUser(`rep-oth-${s}`);
    managerToken = mgr.token;
    vendorToken = ven.token;
    customerToken = cli.token;
    otherCustomerToken = oth.token;
    customerPartnerId = cli.partnerId;

    const partner = await prisma.partner.findUniqueOrThrow({
      where: { id: customerPartnerId },
      select: { publicId: true },
    });
    customerPartnerPublicId = partner.publicId;

    const term = await prisma.paymentTerm.create({
      data: {
        name: `Crédito Rep 15d ${s}`,
        isActive: true,
        paymentTermLines: { create: [{ percent: '100.00', daysDue: 15 }] },
      },
    });
    paymentTermId = term.id;
    paymentTermPublicId = term.publicId;

    const warehouse = await prisma.warehouse.create({
      data: { code: `WH-REP-${s}`, name: `Almacén Rep ${s}`, isActive: true },
    });
    const location = await prisma.stockLocation.create({
      data: {
        warehouseId: warehouse.id,
        code: `LOC-REP-${s}`,
        name: `Ubicación Rep ${s}`,
        locationType: 'INTERNAL',
        isActive: true,
      },
    });
    const pos = await prisma.pOS.create({
      data: { code: `POS-REP-${s}`, name: `Caja Rep ${s}`, warehouseId: warehouse.id },
    });
    const session = await prisma.pOSSession.create({
      data: { posId: pos.id, cashierId: mgr.id, status: 'OPEN' },
    });
    posSessionId = session.id;

    const product = await prisma.product.findFirstOrThrow({
      where: { isActive: true, priceUsd: { gt: 2 } },
      select: { id: true, priceUsd: true },
    });
    productId = product.id;
    productPriceUsd = Number(product.priceUsd);

    await prisma.stockQuant.create({
      data: {
        productId,
        locationId: location.id,
        condition: 'AVAILABLE',
        qtyOnHand: 10,
        qtyReserved: 0,
      },
    });
    await prisma.product.update({
      where: { id: productId },
      data: { qtyAvailable: { increment: 10 } },
    });
  });

  afterAll(async () => {
    if (posSessionId) {
      await prisma.pOSSession.update({
        where: { id: posSessionId },
        data: { status: 'CLOSED_MATCHED', closedAt: new Date() },
      });
    }
    if (paymentTermId) {
      await prisma.paymentTerm.update({
        where: { id: paymentTermId },
        data: { isActive: false },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.updateMany({
        where: { id: { in: createdUserIds } },
        data: { isActive: false },
      });
    }
    await app.close();
  });

  it('enforces RBAC on period reports, returns per-currency totals with pagination, and serves own FC receipt', async () => {
    // 1. Confirm a credit sale so an FC invoice exists for customerToken
    await gql(
      `mutation($input: SetCustomerCreditInput!) { setCustomerCredit(input: $input) { publicId } }`,
      {
        input: {
          partnerPublicId: customerPartnerPublicId,
          creditLimitUsd: (productPriceUsd * 2).toFixed(2),
          paymentTermPublicId,
          reason: 'Crédito AF-06',
        },
      },
      managerToken,
    ).expect(200);

    const salePublicId = randomUUID();
    await gql(
      `mutation($input: CreateCounterOrderInput!) { createCounterOrder(input: $input) { publicId } }`,
      {
        input: {
          publicId: salePublicId,
          customerId: String(customerPartnerId),
          posSessionId: String(posSessionId),
          lines: [{ productId: String(productId), qty: '1' }],
        },
      },
      managerToken,
    ).expect(200);

    const beforeSale = new Date(Date.now() - 1000).toISOString();
    await gql(
      `mutation($publicId: String!) { confirmCounterOrder(publicId: $publicId, isCredit: true) { publicId } }`,
      { publicId: salePublicId },
      managerToken,
    ).expect(200);

    const period = {
      from: new Date(Date.now() - 86_400_000).toISOString(),
      to: new Date(Date.now() + 86_400_000).toISOString(),
    };

    // 2. VENDEDOR cannot query administrative reports -> FORBIDDEN
    const forbidden = await gql(
      `query($p: PeriodInput!) { salesReport(period: $p) { totalCount } }`,
      { p: period },
      vendorToken,
    );
    expect(forbidden.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    // 3. GERENTE queries all 4 reports
    const salesRes = await gql(
      `query($p: PeriodInput!) {
        salesReport(period: $p, skip: 0, take: 10) {
          totals { currencyCode amount }
          cancelledTotals { currencyCode amount }
          totalCount
          details { publicId orderNumber totalUsd totalVes exchangeRateVes }
        }
      }`,
      { p: period },
      managerToken,
    ).expect(200);
    expect(salesRes.body.errors).toBeUndefined();
    expect(salesRes.body.data.salesReport.totals.map((t: { currencyCode: string }) => t.currencyCode)).toEqual([
      'USD',
      'VES',
    ]);
    expect(salesRes.body.data.salesReport.totalCount).toBeGreaterThanOrEqual(1);

    // RF-03: sales by channel and status (one entry per currency)
    const breakdownRes = await gql(
      `query($p: PeriodInput!) { salesReport(period: $p) { breakdown { channel status currencyCode amount count } } }`,
      { p: period },
      managerToken,
    ).expect(200);
    expect(breakdownRes.body.errors).toBeUndefined();
    const counterUsd = breakdownRes.body.data.salesReport.breakdown.find(
      (b: { channel: string; status: string; currencyCode: string }) =>
        b.channel === 'COUNTER' && b.status === 'CONFIRMED' && b.currencyCode === 'USD',
    );
    expect(counterUsd.count).toBeGreaterThanOrEqual(1);
    expect(Number(counterUsd.amount)).toBeGreaterThanOrEqual(productPriceUsd);

    // Stock as of a past date: the counter sale (1 unit out) happened after it.
    const STOCK_PAGE = `query($asOf: DateTime!, $skip: Int) {
      stockReport(asOf: $asOf, skip: $skip, take: 500) { totalCount details { productPublicId qtyAvailable } }
    }`;
    const { publicId: productPublicId } = await prisma.product.findUniqueOrThrow({
      where: { id: productId },
      select: { publicId: true },
    });
    const availableAt = async (asOf: string) => {
      for (let skip = 0; ; skip += 500) {
        const page = await gql(STOCK_PAGE, { asOf, skip }, managerToken).expect(200);
        expect(page.body.errors).toBeUndefined();
        const row = page.body.data.stockReport.details.find(
          (d: { productPublicId: string }) => d.productPublicId === productPublicId,
        );
        if (row) return Number(row.qtyAvailable);
        if (skip + 500 >= page.body.data.stockReport.totalCount) return null;
      }
    };
    const [past, current] = [await availableAt(beforeSale), await availableAt(new Date().toISOString())];
    expect(past).not.toBeNull();
    expect(past! - current!).toBe(1);

    const stockRes = await gql(
      `query($asOf: DateTime!) {
        stockReport(asOf: $asOf, skip: 0, take: 5) {
          totals { currencyCode amount }
          totalCount
          details { productPublicId qtyAvailable unitCostUsd valuationUsd }
        }
      }`,
      { asOf: new Date().toISOString() },
      managerToken,
    ).expect(200);
    expect(stockRes.body.errors).toBeUndefined();
    expect(stockRes.body.data.stockReport.totals[0].currencyCode).toBe('USD');
    expect(stockRes.body.data.stockReport.details.length).toBeGreaterThan(0);

    // Purchases received in the period (by receipt date), totals in the purchase currency.
    const purchasesRes = await gql(
      `query($p: PeriodInput!) {
        purchasesReport(period: $p, skip: 0, take: 5) {
          totals { currencyCode amount }
          usdEquivalentTotals { currencyCode amount }
          bySupplier { supplierName currencyCode amount count }
          totalCount
          details { publicId currencyCode status amount totalUsd orderTotalUsd receivedAt }
        }
      }`,
      { p: { from: new Date(Date.now() - 7 * 86_400_000).toISOString(), to: period.to } },
      managerToken,
    ).expect(200);
    expect(purchasesRes.body.errors).toBeUndefined();
    const purchases = purchasesRes.body.data.purchasesReport;
    for (const d of purchases.details) {
      expect(['RECEIVED', 'PARTIALLY_RECEIVED']).toContain(d.status);
      expect(d.receivedAt).toBeTruthy();
      if (d.currencyCode === 'USD') expect(d.amount).toBe(d.totalUsd);
      expect(Number(d.totalUsd)).toBeLessThanOrEqual(Number(d.orderTotalUsd));
    }
    if (purchases.totalCount > 0) {
      expect(purchases.usdEquivalentTotals).toHaveLength(1);
      expect(purchases.usdEquivalentTotals[0].currencyCode).toBe('USD');
    }

    // A partially received purchase counts only the value received in each period, once.
    const usd = await prisma.currency.findUniqueOrThrow({ where: { code: 'USD' }, select: { id: true } });
    const loc = await prisma.stockLocation.findUniqueOrThrow({
      where: { code: `LOC-REP-${s}` },
      select: { id: true },
    });
    const reason = await prisma.reasonStockMove.findUniqueOrThrow({
      where: { code: 'PURCHASE_IN' },
      select: { id: true },
    });
    const supplier = await prisma.partner.create({
      data: { taxId: `REP${s}`, name: `Proveedor Rep ${s}`, partnerType: 'SUPPLIER' },
    });
    const partial = await prisma.purchase.create({
      data: {
        orderNumber: `OC-REP-${s}`,
        supplierId: supplier.id,
        currencyId: usd.id,
        status: 'PARTIALLY_RECEIVED',
        subtotalUsd: '30.00',
        totalUsd: '30.00',
        createdBy: createdUserIds[0],
        purchaseLines: {
          create: [
            {
              productId,
              orderedQty: '10',
              receivedQty: '7',
              unitCostUsd: '3.00',
              subtotalUsd: '30.00',
              subtotalWithTaxUsd: '30.00',
            },
          ],
        },
      },
      include: { purchaseLines: { select: { id: true } } },
    });
    const longAgo = new Date(Date.now() - 40 * 86_400_000);
    for (const [n, done, completedAt] of [
      [1, '4', longAgo],
      [2, '3', new Date()],
    ] as const) {
      await prisma.stockPicking.create({
        data: {
          pickingNumber: `REC-REP-${s}-${n}`,
          pickingType: 'INCOMING_PURCHASE',
          status: 'COMPLETED',
          sourceLocationId: loc.id,
          destLocationId: loc.id,
          purchaseId: partial.id,
          reasonId: reason.id,
          createdBy: createdUserIds[0],
          completedAt,
          stockMoves: {
            create: [
              {
                productId,
                sourceLocationId: loc.id,
                destLocationId: loc.id,
                expectedQty: '10',
                doneQty: done,
                unitCostUsd: '3.00',
                purchaseLineId: partial.purchaseLines[0].id,
              },
            ],
          },
        },
      });
    }
    const findPartial = async (from: Date, to: Date) => {
      const res = await gql(
        `query($p: PeriodInput!) {
          purchasesReport(period: $p, skip: 0, take: 500) {
            details { publicId amount totalUsd orderTotalUsd }
          }
        }`,
        { p: { from: from.toISOString(), to: to.toISOString() } },
        managerToken,
      ).expect(200);
      expect(res.body.errors).toBeUndefined();
      return res.body.data.purchasesReport.details.find(
        (d: { publicId: string }) => d.publicId === partial.publicId,
      );
    };
    expect(await findPartial(new Date(Date.now() - 86_400_000), new Date(Date.now() + 86_400_000))).toEqual({
      publicId: partial.publicId,
      amount: '9.00',
      totalUsd: '9.00',
      orderTotalUsd: '30.00',
    });
    expect(
      await findPartial(new Date(longAgo.getTime() - 86_400_000), new Date(longAgo.getTime() + 86_400_000)),
    ).toMatchObject({ amount: '12.00', totalUsd: '12.00' });

    const vendorPurchases = await gql(
      `query($p: PeriodInput!) { purchasesReport(period: $p) { totals { amount } } }`,
      { p: period },
      vendorToken,
    );
    expect(vendorPurchases.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    const cashRes = await gql(
      `query($p: PeriodInput!) { cashReport(period: $p, skip: 0, take: 5) { totals { currencyCode amount } totalCount } }`,
      { p: period },
      managerToken,
    ).expect(200);
    expect(cashRes.body.errors).toBeUndefined();

    // 4. Customer retrieves their own FC receipt; for another customer it does not exist (NOT_FOUND)
    const RECEIPT = `
      query($id: String!) {
        myReceipt(salePublicId: $id) {
          documentNumber type totalUsd totalVes
          invoiceLines { productId qty unitPriceUsd totalUsd }
        }
      }
    `;
    const ownReceipt = await gql(RECEIPT, { id: salePublicId }, customerToken).expect(200);
    expect(ownReceipt.body.errors).toBeUndefined();
    expect(ownReceipt.body.data.myReceipt.type).toBe('FC');
    expect(ownReceipt.body.data.myReceipt.invoiceLines.length).toBeGreaterThanOrEqual(1);

    const foreignReceipt = await gql(RECEIPT, { id: salePublicId }, otherCustomerToken);
    expect(foreignReceipt.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');
  });
});
