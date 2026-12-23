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

    const purchasesRes = await gql(
      `query($p: PeriodInput!) { purchasesReport(period: $p, skip: 0, take: 5) { totals { currencyCode amount } totalCount } }`,
      { p: period },
      managerToken,
    ).expect(200);
    expect(purchasesRes.body.errors).toBeUndefined();

    const cashRes = await gql(
      `query($p: PeriodInput!) { cashReport(period: $p, skip: 0, take: 5) { totals { currencyCode amount } totalCount } }`,
      { p: period },
      managerToken,
    ).expect(200);
    expect(cashRes.body.errors).toBeUndefined();

    // 4. Customer retrieves their own FC receipt; another customer gets FORBIDDEN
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
    expect(foreignReceipt.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
  });
});
