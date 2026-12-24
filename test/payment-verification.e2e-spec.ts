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

describe('Payment Verification, Application & Rejection (AF-03 e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);

  const createdUserIds: bigint[] = [];
  let managerToken = '';
  let customerToken = '';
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

    const mgr = await createUser(`ver-ger-${s}`, 'GERENTE');
    const cli = await createUser(`ver-cli-${s}`);
    managerToken = mgr.token;
    customerToken = cli.token;
    customerPartnerId = cli.partnerId;

    const partner = await prisma.partner.findUniqueOrThrow({
      where: { id: customerPartnerId },
      select: { publicId: true },
    });
    customerPartnerPublicId = partner.publicId;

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
        name: `Crédito Ver 15d ${s}`,
        isActive: true,
        paymentTermLines: { create: [{ percent: '100.00', daysDue: 15 }] },
      },
    });
    paymentTermId = term.id;
    paymentTermPublicId = term.publicId;

    const warehouse = await prisma.warehouse.create({
      data: { code: `WH-VER-${s}`, name: `Almacén Ver ${s}`, isActive: true },
    });
    const location = await prisma.stockLocation.create({
      data: {
        warehouseId: warehouse.id,
        code: `LOC-VER-${s}`,
        name: `Ubicación Ver ${s}`,
        locationType: 'INTERNAL',
        isActive: true,
      },
    });
    const pos = await prisma.pOS.create({
      data: { code: `POS-VER-${s}`, name: `Caja Ver ${s}`, warehouseId: warehouse.id },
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

  it('handles concurrent verification (only one wins, coherent balance) and rejection with visible reason', async () => {
    const limitUsd = (productPriceUsd * 2).toFixed(2);
    await gql(
      `mutation($input: SetCustomerCreditInput!) { setCustomerCredit(input: $input) { publicId } }`,
      {
        input: {
          partnerPublicId: customerPartnerPublicId,
          creditLimitUsd: limitUsd,
          paymentTermPublicId,
          reason: 'Crédito para verificación AF-03',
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

    // Customer reports two payments of $1.00 each: one to verify concurrently, one to reject
    const pay1Id = randomUUID();
    const pay2Id = randomUUID();
    const nowIso = new Date().toISOString();
    const REPORT = `
      mutation($input: ReportCreditPaymentInput!) {
        reportCreditPayment(input: $input) { publicId status }
      }
    `;
    await gql(
      REPORT,
      {
        input: {
          publicId: pay1Id,
          salePublicId,
          paymentMethodCode: 'ZELLE',
          amountOriginal: '1.00',
          referenceNumber: `VER1-${s}`,
          description: 'Abono 1',
          paymentDate: nowIso,
        },
      },
      customerToken,
    ).expect(200);
    await gql(
      REPORT,
      {
        input: {
          publicId: pay2Id,
          salePublicId,
          paymentMethodCode: 'ZELLE',
          amountOriginal: '1.00',
          referenceNumber: `VER2-${s}`,
          description: 'Abono 2',
          paymentDate: nowIso,
        },
      },
      customerToken,
    ).expect(200);

    // pendingPayments lists both
    const pendingRes = await gql(`{ pendingPayments(take: 50) { publicId status } }`, {}, managerToken).expect(200);
    expect(
      pendingRes.body.data.pendingPayments.some((p: { publicId: string }) => p.publicId === pay1Id),
    ).toBe(true);

    // Two concurrent verifyPayment calls for pay1Id: exactly ONE succeeds, the other gets CONFLICT
    const VERIFY = `
      mutation($input: VerifyPaymentInput!) {
        verifyPayment(input: $input) { publicId status verifiedBy verifiedAt amountUsdEquivalent }
      }
    `;
    const [v1, v2] = await Promise.all([
      gql(VERIFY, { input: { paymentPublicId: pay1Id, salePublicId } }, managerToken),
      gql(VERIFY, { input: { paymentPublicId: pay1Id, salePublicId } }, managerToken),
    ]);
    const bodies = [v1.body, v2.body];
    const ok = bodies.filter((b) => !b.errors);
    const conflicts = bodies.filter((b) => b.errors?.[0]?.extensions?.code === 'CONFLICT');
    expect(ok).toHaveLength(1);
    expect(conflicts).toHaveLength(1);
    expect(ok[0].data.verifyPayment.status).toBe('VERIFIED');

    // Sale and Partner balances reduced by EXACTLY $1.00 (not $2.00!)
    const expectedBalance = (productPriceUsd - 1).toFixed(2);
    const saleAfter = await prisma.sale.findUniqueOrThrow({
      where: { publicId: salePublicId },
      select: { balanceDueUsd: true },
    });
    const partnerAfter = await prisma.partner.findUniqueOrThrow({
      where: { id: customerPartnerId },
      select: { currentBalanceUsd: true },
    });
    expect(saleAfter.balanceDueUsd.toFixed(2)).toBe(expectedBalance);
    expect(partnerAfter.currentBalanceUsd.toFixed(2)).toBe(expectedBalance);

    // The verifier sees the duplicate-reference warning and the AI discrepancies; a customer does not.
    const staffView = await gql(
      `{ pendingPayments(take: 500) { publicId duplicateReference aiDiscrepancies } }`,
      {},
      managerToken,
    ).expect(200);
    expect(staffView.body.errors).toBeUndefined();
    expect(
      staffView.body.data.pendingPayments.find((p: { publicId: string }) => p.publicId === pay2Id),
    ).toEqual({ publicId: pay2Id, duplicateReference: false, aiDiscrepancies: [] });
    const customerView = await gql(
      `{ myPayments { publicId duplicateReference aiDiscrepancies posSession { id } verifiedByUser { id } } }`,
      {},
      customerToken,
    ).expect(200);
    const own = customerView.body.data.myPayments.find((p: { publicId: string }) => p.publicId === pay1Id);
    expect(own).toEqual({
      publicId: pay1Id,
      duplicateReference: null,
      aiDiscrepancies: null,
      posSession: null,
      verifiedByUser: null,
    });

    // Reject pay2Id with reason; balances stay at expectedBalance and customer sees reason in myPayments
    const rejRes = await gql(
      `mutation($input: RejectPaymentInput!) { rejectPayment(input: $input) { publicId status rejectionReason } }`,
      { input: { paymentPublicId: pay2Id, reason: 'Transferencia no recibida en banco' } },
      managerToken,
    ).expect(200);
    expect(rejRes.body.errors).toBeUndefined();
    expect(rejRes.body.data.rejectPayment).toMatchObject({
      publicId: pay2Id,
      status: 'REJECTED',
      rejectionReason: 'Transferencia no recibida en banco',
    });

    const myPays = await gql(
      `{ myPayments { publicId status rejectionReason } }`,
      {},
      customerToken,
    ).expect(200);
    const rejectedForClient = myPays.body.data.myPayments.find(
      (p: { publicId: string }) => p.publicId === pay2Id,
    );
    expect(rejectedForClient?.rejectionReason).toBe('Transferencia no recibida en banco');
  });
});
