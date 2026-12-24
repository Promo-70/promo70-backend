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

describe('Credit Account & Reported Payments (AF-02 e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);

  const createdUserIds: bigint[] = [];
  let managerToken = '';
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

    const mgr = await createUser(`pay-ger-${s}`, 'GERENTE');
    const cli = await createUser(`pay-cli-${s}`);
    const other = await createUser(`pay-oth-${s}`);
    managerToken = mgr.token;
    customerToken = cli.token;
    otherCustomerToken = other.token;
    customerPartnerId = cli.partnerId;

    const partner = await prisma.partner.findUniqueOrThrow({
      where: { id: customerPartnerId },
      select: { publicId: true },
    });
    customerPartnerPublicId = partner.publicId;

    // Ensure rate in force
    const existingRate = await prisma.rate.findFirst({ orderBy: { effectiveDate: 'desc' } });
    if (!existingRate) {
      const usd = await prisma.currency.findFirstOrThrow({ where: { code: 'USD' } });
      const ves = await prisma.currency.findFirstOrThrow({ where: { code: 'VES' } });
      await prisma.rate.create({
        data: {
          fromCurrencyId: usd.id,
          toCurrencyId: ves.id,
          rateValue: '50.000000',
          effectiveDate: new Date(Date.now() - 86_400_000),
          source: 'MANUAL',
          registeredBy: mgr.id,
        },
      });
    }

    // Ensure an active USD electronic payment method (ZELLE)
    const usd = await prisma.currency.findFirstOrThrow({ where: { code: 'USD' } });
    await prisma.paymentMethod.upsert({
      where: { code: 'ZELLE' },
      update: { isActive: true, requiresReference: true },
      create: {
        code: 'ZELLE',
        name: 'Zelle USD',
        currencyId: usd.id,
        requiresReference: true,
        isActive: true,
      },
    });

    const term = await prisma.paymentTerm.create({
      data: {
        name: `Crédito Pay 15d ${s}`,
        isActive: true,
        paymentTermLines: { create: [{ percent: '100.00', daysDue: 15 }] },
      },
    });
    paymentTermId = term.id;
    paymentTermPublicId = term.publicId;

    // Isolated warehouse + location + POS + session
    const warehouse = await prisma.warehouse.create({
      data: { code: `WH-PAY-${s}`, name: `Almacén Pagos ${s}`, isActive: true },
    });
    const location = await prisma.stockLocation.create({
      data: {
        warehouseId: warehouse.id,
        code: `LOC-PAY-${s}`,
        name: `Ubicación Pagos ${s}`,
        locationType: 'INTERNAL',
        isActive: true,
      },
    });
    const pos = await prisma.pOS.create({
      data: { code: `POS-PAY-${s}`, name: `Caja Pagos ${s}`, warehouseId: warehouse.id },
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

  it('shows customer credit account, reports payment idempotently without reducing balance, and enforces ownership/RBAC', async () => {
    // 1. GERENTE grants credit limit and confirms a credit counter order for the customer
    const limitUsd = (productPriceUsd * 2).toFixed(2);
    await gql(
      `mutation($input: SetCustomerCreditInput!) { setCustomerCredit(input: $input) { publicId } }`,
      {
        input: {
          partnerPublicId: customerPartnerPublicId,
          creditLimitUsd: limitUsd,
          paymentTermPublicId,
          reason: 'Crédito para pruebas AF-02',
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

    const confirmed = await gql(
      `mutation($publicId: String!) { confirmCounterOrder(publicId: $publicId, isCredit: true) { publicId isCreditSale balanceDueUsd } }`,
      { publicId: salePublicId },
      managerToken,
    ).expect(200);
    expect(confirmed.body.errors).toBeUndefined();

    // 2. Customer views myCreditAccount
    const accountRes = await gql(
      `{ myCreditAccount { publicId totalUsd verifiedPaidUsd balanceDueUsd dueDate isOverdue } }`,
      {},
      customerToken,
    ).expect(200);
    expect(accountRes.body.errors).toBeUndefined();
    const order = accountRes.body.data.myCreditAccount.find(
      (o: { publicId: string }) => o.publicId === salePublicId,
    );
    expect(order).toBeDefined();
    expect(order.balanceDueUsd).toBe(productPriceUsd.toFixed(2));
    expect(order.verifiedPaidUsd).toBe('0.00');

    // 3. Another customer cannot report a payment on this order: it does not exist for them (NOT_FOUND)
    const REPORT = `
      mutation($input: ReportCreditPaymentInput!) {
        reportCreditPayment(input: $input) { id publicId status amountOriginal amountUsdEquivalent referenceNumber }
      }
    `;
    const paymentPublicId = randomUUID();
    const paymentDate = new Date().toISOString();
    const foreignRes = await gql(
      REPORT,
      {
        input: {
          publicId: paymentPublicId,
          salePublicId,
          paymentMethodCode: 'ZELLE',
          amountOriginal: '1.00',
          referenceNumber: `ZEL-${s}`,
          description: 'Intento ajeno',
          paymentDate,
        },
      },
      otherCustomerToken,
    );
    expect(foreignRes.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');

    // 4. Owner reports payment -> REPORTED, balance does NOT change, idempotent on retry
    const payInput = {
      publicId: paymentPublicId,
      salePublicId,
      paymentMethodCode: 'ZELLE',
      amountOriginal: '1.00',
      referenceNumber: `ZEL-${s}`,
      description: 'Abono inicial por Zelle',
      paymentDate,
    };
    const firstPay = await gql(REPORT, { input: payInput }, customerToken).expect(200);
    expect(firstPay.body.errors).toBeUndefined();
    expect(firstPay.body.data.reportCreditPayment.status).toBe('REPORTED');

    const retryPay = await gql(REPORT, { input: payInput }, customerToken).expect(200);
    expect(retryPay.body.data.reportCreditPayment.id).toBe(
      firstPay.body.data.reportCreditPayment.id,
    );

    const saleAfter = await prisma.sale.findUniqueOrThrow({
      where: { publicId: salePublicId },
      select: { balanceDueUsd: true },
    });
    expect(saleAfter.balanceDueUsd.toFixed(2)).toBe(productPriceUsd.toFixed(2));

    // The order the customer indicated is kept with the report (provisional PaymentPartial).
    const partials = await prisma.paymentPartial.findMany({
      where: { payment: { publicId: paymentPublicId } },
      select: { sale: { select: { publicId: true } }, amountAppliedUsd: true },
    });
    expect(partials).toEqual([
      { sale: { publicId: salePublicId }, amountAppliedUsd: expect.anything() },
    ]);
    expect(partials[0].amountAppliedUsd.toFixed(2)).toBe('1.00');

    // The same publicId with another payment date is another request (CONFLICT).
    const otherDate = await gql(
      REPORT,
      { input: { ...payInput, paymentDate: new Date(Date.now() - 86_400_000).toISOString() } },
      customerToken,
    );
    expect(otherDate.body.errors?.[0]?.extensions?.code).toBe('CONFLICT');

    // A report above the balance left after the pending reports is refused.
    const tooMuch = await gql(
      REPORT,
      {
        input: {
          ...payInput,
          publicId: randomUUID(),
          referenceNumber: `ZEL2-${s}`,
          amountOriginal: (productPriceUsd - 0.5).toFixed(2),
        },
      },
      customerToken,
    );
    expect(tooMuch.body.errors?.[0]?.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'amountOriginal' },
    });

    // 5. Customer sees payment in myPayments; cannot query staff payments
    const myPays = await gql(`{ myPayments { publicId status } }`, {}, customerToken).expect(200);
    expect(
      myPays.body.data.myPayments.some(
        (p: { publicId: string }) => p.publicId === paymentPublicId,
      ),
    ).toBe(true);

    const staffDenied = await gql(`{ payments { publicId } }`, {}, customerToken);
    expect(staffDenied.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    const staffOk = await gql(
      `{ payments(filter: { status: REPORTED }) { publicId status } }`,
      {},
      managerToken,
    ).expect(200);
    expect(staffOk.body.errors).toBeUndefined();
  });
});
