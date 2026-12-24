import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { RECEIPT_EXTRACTION_GATEWAY } from './../src/payments/receipt-extraction.gateway.js';
import { FakeReceiptExtractionGateway } from './../src/payments/testing/fake-receipt-extraction.gateway.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser } from './helpers/auth-e2e.helper.js';

describe('AI Receipt Extraction (AF-04 e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const fakeGateway = new FakeReceiptExtractionGateway();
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
    // Receipt images are read only from the configured storage/CDN hosts (SSRF guard).
    process.env.RECEIPT_IMAGE_HOSTS = 'cdn.example.test';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(RECEIPT_EXTRACTION_GATEWAY)
      .useValue(fakeGateway)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const mgr = await createUser(`ext-ger-${s}`, 'GERENTE');
    const cli = await createUser(`ext-cli-${s}`);
    const oth = await createUser(`ext-oth-${s}`);
    managerToken = mgr.token;
    customerToken = cli.token;
    otherCustomerToken = oth.token;
    customerPartnerId = cli.partnerId;

    const partner = await prisma.partner.findUniqueOrThrow({
      where: { id: customerPartnerId },
      select: { publicId: true },
    });
    customerPartnerPublicId = partner.publicId;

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
        name: `Crédito Ext 15d ${s}`,
        isActive: true,
        paymentTermLines: { create: [{ percent: '100.00', daysDue: 15 }] },
      },
    });
    paymentTermId = term.id;
    paymentTermPublicId = term.publicId;

    const warehouse = await prisma.warehouse.create({
      data: { code: `WH-EXT-${s}`, name: `Almacén Ext ${s}`, isActive: true },
    });
    const location = await prisma.stockLocation.create({
      data: {
        warehouseId: warehouse.id,
        code: `LOC-EXT-${s}`,
        name: `Ubicación Ext ${s}`,
        locationType: 'INTERNAL',
        isActive: true,
      },
    });
    const pos = await prisma.pOS.create({
      data: { code: `POS-EXT-${s}`, name: `Caja Ext ${s}`, warehouseId: warehouse.id },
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

  const EXTRACT = `
    mutation($input: ExtractReceiptInput!) {
      extractReceipt(input: $input) {
        readable message amount date reference
        confidence { amount date reference }
      }
    }
  `;

  it('extracts receipt fields into Payment.aiExtraction without changing status/balances, degrades on unreadable, and enforces privacy', async () => {
    const limitUsd = (productPriceUsd * 2).toFixed(2);
    await gql(
      `mutation($input: SetCustomerCreditInput!) { setCustomerCredit(input: $input) { publicId } }`,
      {
        input: {
          partnerPublicId: customerPartnerPublicId,
          creditLimitUsd: limitUsd,
          paymentTermPublicId,
          reason: 'Crédito AF-04',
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

    const paymentPublicId = randomUUID();
    await gql(
      `mutation($input: ReportCreditPaymentInput!) { reportCreditPayment(input: $input) { publicId status } }`,
      {
        input: {
          publicId: paymentPublicId,
          salePublicId,
          paymentMethodCode: 'ZELLE',
          amountOriginal: '1.00',
          referenceNumber: `EXT-${s}`,
          description: 'Pago con comprobante',
          paymentDate: new Date().toISOString(),
          receiptImageUrl: 'https://cdn.example.test/receipts/demo.jpg',
        },
      },
      customerToken,
    ).expect(200);

    // Owner extracts receipt -> readable suggestion saved in aiExtraction, status remains REPORTED
    fakeGateway.nextResponse = {
      readable: true,
      amount: '1.00',
      date: '2026-12-23T14:00:00.000Z',
      reference: `EXT-${s}`,
      confidence: { amount: 0.98, date: 0.92, reference: 0.95 },
    };
    const res = await gql(
      EXTRACT,
      { input: { paymentPublicId } },
      customerToken,
    ).expect(200);
    expect(res.body.errors).toBeUndefined();
    expect(res.body.data.extractReceipt).toMatchObject({
      readable: true,
      amount: '1.00',
      reference: `EXT-${s}`,
    });

    const dbPay = await prisma.payment.findUniqueOrThrow({
      where: { publicId: paymentPublicId },
      select: { status: true, aiExtraction: true },
    });
    expect(dbPay.status).toBe('REPORTED');
    expect(dbPay.aiExtraction).toBeTruthy();

    // Another customer does not see the payment (NOT_FOUND)
    const foreign = await gql(
      EXTRACT,
      { input: { paymentPublicId } },
      otherCustomerToken,
    );
    expect(foreign.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');

    // With a payment only its stored receipt is read; other hosts are refused (SSRF)
    const otherUrl = await gql(
      EXTRACT,
      { input: { paymentPublicId, receiptImageUrl: 'https://cdn.example.test/receipts/other.jpg' } },
      customerToken,
    );
    expect(otherUrl.body.errors?.[0]?.extensions).toMatchObject({
      code: 'VAL-001',
      details: { field: 'receiptImageUrl', reason: 'INVALID' },
    });
    const internal = await gql(
      EXTRACT,
      { input: { receiptImageUrl: 'http://169.254.169.254/latest/meta-data' } },
      customerToken,
    );
    expect(internal.body.errors?.[0]?.extensions).toMatchObject({
      code: 'VAL-001',
      details: { field: 'receiptImageUrl', reason: 'INVALID' },
    });

    // Unreadable image degrades gracefully without GraphQL error
    fakeGateway.nextResponse = { readable: false };
    const unreadable = await gql(
      EXTRACT,
      { input: { receiptImageUrl: 'https://cdn.example.test/receipts/blurry.jpg' } },
      managerToken,
    ).expect(200);
    expect(unreadable.body.errors).toBeUndefined();
    expect(unreadable.body.data.extractReceipt.readable).toBe(false);
    expect(unreadable.body.data.extractReceipt.message).toBeTruthy();

    // Extraction is audited on the payment it was saved to
    const audit = await prisma.auditLog.findFirst({
      where: { entityName: 'Payment', entityPublicId: paymentPublicId, action: 'UPDATE' },
    });
    expect(audit).toBeTruthy();
  });
});
