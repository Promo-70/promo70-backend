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

describe('Customer Credit Rules & Concurrent Limit Guard (AF-01 e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);

  const createdUserIds: bigint[] = [];
  let managerToken = '';
  let vendorToken = '';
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

  async function createUser(username: string, roleCode: string) {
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
    createdUserIds.push(user.id);
    const role = await prisma.role.findUniqueOrThrow({
      where: { code: roleCode },
      select: { id: true },
    });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await app.get(RbacService).invalidateUser(user.publicId);
    return { token: signed.accessToken, id: user.id };
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const mgr = await createUser(`cred-ger-${s}`, 'GERENTE');
    const ven = await createUser(`cred-ven-${s}`, 'VENDEDOR');
    managerToken = mgr.token;
    vendorToken = ven.token;

    // Ensure a PaymentTerm with 15 days due
    const term = await prisma.paymentTerm.create({
      data: {
        name: `Crédito 15d ${s}`,
        isActive: true,
        paymentTermLines: { create: [{ percent: '100.00', daysDue: 15 }] },
      },
    });
    paymentTermId = term.id;
    paymentTermPublicId = term.publicId;

    // Ensure an active rate for today
    const existingRate = await prisma.rate.findFirst({ orderBy: { effectiveDate: 'desc' } });
    if (!existingRate) {
      const usd = await prisma.currency.findFirstOrThrow({ where: { code: 'USD' } });
      const ves = await prisma.currency.findFirstOrThrow({ where: { code: 'VES' } });
      await prisma.rate.create({
        data: {
          fromCurrencyId: usd.id,
          toCurrencyId: ves.id,
          rateValue: '50.000000',
          effectiveDate: new Date(),
          source: 'MANUAL',
          registeredBy: mgr.id,
        },
      });
    }

    // Create a customer Partner for credit tests
    const partner = await prisma.partner.create({
      data: {
        partnerType: 'CUSTOMER',
        name: `Cliente Crédito ${s}`,
        taxId: `J-CR-${s.toUpperCase()}`,
        email: `credito-${s}@example.test`,
        creditLimitUsd: '0.00',
        currentBalanceUsd: '0.00',
      },
    });
    customerPartnerId = partner.id;
    customerPartnerPublicId = partner.publicId;

    // Create an isolated Warehouse, StockLocation, POS and open POSSession so parallel e2e suites never collide
    const warehouse = await prisma.warehouse.create({
      data: {
        code: `WH-CR-${s}`,
        name: `Almacén Crédito ${s}`,
        isActive: true,
      },
    });
    const location = await prisma.stockLocation.create({
      data: {
        warehouseId: warehouse.id,
        code: `LOC-CR-${s}`,
        name: `Ubicación Crédito ${s}`,
        locationType: 'INTERNAL',
        isActive: true,
      },
    });
    const pos = await prisma.pOS.create({
      data: {
        code: `POS-CR-${s}`,
        name: `Caja Crédito ${s}`,
        warehouseId: warehouse.id,
      },
    });
    const session = await prisma.pOSSession.create({
      data: {
        posId: pos.id,
        cashierId: mgr.id,
        status: 'OPEN',
      },
    });
    posSessionId = session.id;

    // Pick an active product and stock our isolated warehouse with plenty of free units
    const product = await prisma.product.findFirstOrThrow({
      where: { isActive: true, priceUsd: { gt: 1 } },
      select: { id: true, priceUsd: true },
    });
    productId = product.id;
    productPriceUsd = Number(product.priceUsd);

    await prisma.stockQuant.create({
      data: {
        productId,
        locationId: location.id,
        condition: 'AVAILABLE',
        qtyOnHand: 20,
        qtyReserved: 0,
      },
    });
    await prisma.product.update({
      where: { id: productId },
      data: { qtyAvailable: { increment: 20 } },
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
    if (customerPartnerId) {
      await prisma.partner.update({
        where: { id: customerPartnerId },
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

  const SET_CREDIT = `
    mutation($input: SetCustomerCreditInput!) {
      setCustomerCredit(input: $input) { publicId creditLimitUsd paymentTermId }
    }
  `;
  const CREDIT_STATUS = `
    query($id: String!) {
      creditStatus(partnerPublicId: $id) {
        partnerPublicId creditLimitUsd currentBalanceUsd availableCreditUsd
        paymentTerm { publicId name maxDaysDue }
      }
    }
  `;
  const CREATE_ORDER = `
    mutation($input: CreateCounterOrderInput!) {
      createCounterOrder(input: $input) { id publicId totalUsd }
    }
  `;
  const CONFIRM_ORDER = `
    mutation($publicId: String!, $isCredit: Boolean, $creditOverride: CreditOverrideInput) {
      confirmCounterOrder(publicId: $publicId, isCredit: $isCredit, creditOverride: $creditOverride) {
        publicId status isCreditSale dueDate balanceDueUsd creditOverrideBy creditOverrideReason
      }
    }
  `;

  it('sets customer credit with RBAC + audit, validates limit on credit confirmation, and handles EXTEND/REJECT', async () => {
    const oneUnitLimit = productPriceUsd.toFixed(2);

    // VENDEDOR cannot update credit limit
    const forbidden = await gql(
      SET_CREDIT,
      {
        input: {
          partnerPublicId: customerPartnerPublicId,
          creditLimitUsd: oneUnitLimit,
          paymentTermPublicId,
          reason: 'Intento sin permiso',
        },
      },
      vendorToken,
    );
    expect(forbidden.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    // GERENTE assigns credit limit equal to 1 unit + 15d term
    const setRes = await gql(
      SET_CREDIT,
      {
        input: {
          partnerPublicId: customerPartnerPublicId,
          creditLimitUsd: oneUnitLimit,
          paymentTermPublicId,
          reason: 'Aprobación inicial AF-01',
        },
      },
      managerToken,
    ).expect(200);
    expect(setRes.body.errors).toBeUndefined();
    expect(
      Number(setRes.body.data.setCustomerCredit.creditLimitUsd).toFixed(2),
    ).toBe(oneUnitLimit);

    // VENDEDOR can read creditStatus
    const statusRes = await gql(
      CREDIT_STATUS,
      { id: customerPartnerPublicId },
      vendorToken,
    ).expect(200);
    expect(statusRes.body.errors).toBeUndefined();
    expect(statusRes.body.data.creditStatus).toMatchObject({
      partnerPublicId: customerPartnerPublicId,
      creditLimitUsd: oneUnitLimit,
      currentBalanceUsd: '0.00',
      availableCreditUsd: oneUnitLimit,
      paymentTerm: { publicId: paymentTermPublicId, maxDaysDue: 15 },
    });

    // Two concurrent drafts of 1 unit each: limit only covers ONE (RT-04 / RT-08)
    const draft1Id = randomUUID();
    const draft2Id = randomUUID();
    for (const draftId of [draft1Id, draft2Id]) {
      const created = await gql(
        CREATE_ORDER,
        {
          input: {
            publicId: draftId,
            customerId: String(customerPartnerId),
            posSessionId: String(posSessionId),
            lines: [{ productId: String(productId), qty: '1' }],
          },
        },
        managerToken,
      ).expect(200);
      expect(created.body.errors).toBeUndefined();
    }

    const [c1, c2] = await Promise.all([
      gql(CONFIRM_ORDER, { publicId: draft1Id, isCredit: true }, managerToken),
      gql(CONFIRM_ORDER, { publicId: draft2Id, isCredit: true }, managerToken),
    ]);

    const outcomes = [c1.body, c2.body];
    const succeeded = outcomes.filter((o) => !o.errors);
    const exceeded = outcomes.filter(
      (o) => o.errors?.[0]?.extensions?.code === 'CREDIT_LIMIT_EXCEEDED',
    );
    expect(succeeded).toHaveLength(1);
    expect(exceeded).toHaveLength(1);
    expect(succeeded[0].data.confirmCounterOrder.isCreditSale).toBe(true);
    expect(succeeded[0].data.confirmCounterOrder.dueDate).toBeTruthy();
    expect(
      Number(succeeded[0].data.confirmCounterOrder.balanceDueUsd).toFixed(2),
    ).toBe(oneUnitLimit);

    // The draft that failed can now be explicitly REJECTED (audit persists) and then EXTENDED
    const failedDraftId =
      c1.body.errors ? draft1Id : draft2Id;

    const rejected = await gql(
      CONFIRM_ORDER,
      {
        publicId: failedDraftId,
        isCredit: true,
        creditOverride: {
          decision: 'REJECT',
          reason: 'Rechazo temporal por revisión de cartera',
        },
      },
      managerToken,
    );
    expect(rejected.body.errors?.[0]?.extensions?.code).toBe('CREDIT_LIMIT_EXCEEDED');
    const rejectAudit = await prisma.auditLog.findFirst({
      where: { entityName: 'Sale', entityPublicId: failedDraftId, action: 'REJECT' },
    });
    expect(rejectAudit?.reason).toBe('Rechazo temporal por revisión de cartera');

    const extended = await gql(
      CONFIRM_ORDER,
      {
        publicId: failedDraftId,
        isCredit: true,
        creditOverride: {
          decision: 'EXTEND',
          reason: 'Ampliación autorizada por gerencia',
        },
      },
      managerToken,
    ).expect(200);
    expect(extended.body.errors).toBeUndefined();
    expect(extended.body.data.confirmCounterOrder.isCreditSale).toBe(true);
    expect(extended.body.data.confirmCounterOrder.creditOverrideReason).toBe(
      'Ampliación autorizada por gerencia',
    );
  });
});
