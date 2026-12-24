import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser } from './helpers/auth-e2e.helper.js';

describe('Cash Closing by Currency & Method with Difference Authorization (AF-05 e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);
  const createdUserIds: bigint[] = [];

  let managerToken = '';
  let cashierToken = '';
  let cashierUserId = 0n;
  let managerUserId = 0n;
  let posSessionPublicId = '';
  let posPublicId = '';
  let otherCashierToken = '';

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
      select: { id: true, publicId: true, partnerId: true },
    });
    createdUserIds.push(user.id);
    const role = await prisma.role.findUniqueOrThrow({
      where: { code: roleCode },
      select: { id: true },
    });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await app.get(RbacService).invalidateUser(user.publicId);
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

    const mgr = await createUser(`cc-ger-${s}`, 'GERENTE');
    const csh = await createUser(`cc-caj-${s}`, 'CAJERO');
    managerToken = mgr.token;
    cashierToken = csh.token;
    managerUserId = mgr.id;
    cashierUserId = csh.id;
    otherCashierToken = (await createUser(`cc-caj2-${s}`, 'CAJERO')).token;

    const usd = await prisma.currency.findFirstOrThrow({ where: { code: 'USD' } });
    const ves = await prisma.currency.findFirstOrThrow({ where: { code: 'VES' } });
    let rate = await prisma.rate.findFirst({ orderBy: { effectiveDate: 'desc' } });
    if (!rate) {
      rate = await prisma.rate.create({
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

    const cashUsd = await prisma.paymentMethod.upsert({
      where: { code: 'CASH_USD' },
      update: { isActive: true },
      create: {
        code: 'CASH_USD',
        name: 'Efectivo USD',
        currencyId: usd.id,
        requiresReference: false,
        isActive: true,
      },
    });
    const pagoMovil = await prisma.paymentMethod.upsert({
      where: { code: 'PAGO_MOVIL' },
      update: { isActive: true },
      create: {
        code: 'PAGO_MOVIL',
        name: 'Pago Móvil',
        currencyId: ves.id,
        requiresReference: true,
        isActive: true,
      },
    });

    const warehouse = await prisma.warehouse.create({
      data: { code: `WH-CC-${s}`, name: `Almacén Cierre ${s}`, isActive: true },
    });
    // The POS is created by management and the session opened by the cashier, both through the API.
    const created = await gql(
      `mutation($input: CreatePosInput!) { createPos(input: $input) { publicId code isActive } }`,
      { input: { code: `pos-cc-${s}`, name: `Caja Cierre ${s}`, warehouseId: String(warehouse.id) } },
      managerToken,
    ).expect(200);
    expect(created.body.errors).toBeUndefined();
    expect(created.body.data.createPos.code).toBe(`POS-CC-${s}`.toUpperCase());
    posPublicId = created.body.data.createPos.publicId;
    const opened = await gql(
      `mutation($input: OpenPosSessionInput!) { openPosSession(input: $input) { id publicId status } }`,
      { input: { posPublicId } },
      cashierToken,
    ).expect(200);
    expect(opened.body.errors).toBeUndefined();
    expect(opened.body.data.openPosSession.status).toBe('OPEN');
    posSessionPublicId = opened.body.data.openPosSession.publicId;
    const session = await prisma.pOSSession.findUniqueOrThrow({
      where: { publicId: posSessionPublicId },
    });

    // Seed two VERIFIED payments in USD and VES for this session
    const now = new Date();
    await prisma.payment.create({
      data: {
        partnerId: csh.partnerId,
        paymentMethodId: cashUsd.id,
        posSessionId: session.id,
        currencyId: usd.id,
        rateId: rate.id,
        exchangeRateVes: '1.000000',
        amountOriginal: '100.00',
        amountUsdEquivalent: '100.00',
        status: 'VERIFIED',
        paymentDate: now,
        reportedBy: cashierUserId,
        verifiedBy: managerUserId,
        verifiedAt: now,
      },
    });
    await prisma.payment.create({
      data: {
        partnerId: csh.partnerId,
        paymentMethodId: pagoMovil.id,
        posSessionId: session.id,
        currencyId: ves.id,
        rateId: rate.id,
        exchangeRateVes: '50.000000',
        amountOriginal: '2500.00',
        amountUsdEquivalent: '50.00',
        referenceNumber: `CC-PM-${s}`,
        status: 'VERIFIED',
        paymentDate: now,
        reportedBy: cashierUserId,
        verifiedBy: managerUserId,
        verifiedAt: now,
      },
    });
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.user.updateMany({
        where: { id: { in: createdUserIds } },
        data: { isActive: false },
      });
    }
    await app.close();
  });

  it('manages POS terminals and sessions: one running session per POS and per cashier', async () => {
    const OPEN = `mutation($input: OpenPosSessionInput!) { openPosSession(input: $input) { publicId status } }`;

    // A cashier cannot create terminals.
    const denied = await gql(
      `mutation($input: CreatePosInput!) { createPos(input: $input) { publicId } }`,
      { input: { code: `X-${s}`, name: 'x', warehouseId: '1' } },
      cashierToken,
    );
    expect(denied.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    // Repeating the opening returns the same session; another cashier is refused.
    const again = await gql(OPEN, { input: { posPublicId } }, cashierToken);
    expect(again.body.data.openPosSession.publicId).toBe(posSessionPublicId);
    const other = await gql(OPEN, { input: { posPublicId } }, otherCashierToken);
    expect(other.body.errors?.[0]?.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'posPublicId' },
    });

    const mine = await gql(`{ myOpenPosSession { publicId status } }`, {}, cashierToken);
    expect(mine.body.data.myOpenPosSession.publicId).toBe(posSessionPublicId);
    const none = await gql(`{ myOpenPosSession { publicId } }`, {}, otherCashierToken);
    expect(none.body.data.myOpenPosSession).toBeNull();

    const list = await gql(
      `query($f: PosSessionFilter) { posSessions(filter: $f) { publicId status cashierId } }`,
      { f: { posPublicId, status: 'OPEN' } },
      managerToken,
    );
    expect(list.body.errors).toBeUndefined();
    expect(list.body.data.posSessions).toEqual([
      { publicId: posSessionPublicId, status: 'OPEN', cashierId: String(cashierUserId) },
    ]);
    // A cashier lists only their own sessions; another cashier's are not listed.
    const own = await gql(
      `query($f: PosSessionFilter) { posSessions(filter: $f) { publicId cashierId } }`,
      { f: { posPublicId } },
      cashierToken,
    );
    expect(own.body.errors).toBeUndefined();
    expect(own.body.data.posSessions).toEqual([{ publicId: posSessionPublicId, cashierId: String(cashierUserId) }]);
    const foreignList = await gql(
      `query($f: PosSessionFilter) { posSessions(filter: $f) { publicId } }`,
      { f: { posPublicId } },
      otherCashierToken,
    );
    expect(foreignList.body.errors).toBeUndefined();
    expect(foreignList.body.data.posSessions).toEqual([]);
    const terminals = await gql(`{ posTerminals(isActive: true, take: 500) { publicId } }`, {}, cashierToken);
    expect(terminals.body.errors).toBeUndefined();
    expect(terminals.body.data.posTerminals.map((p: { publicId: string }) => p.publicId)).toContain(posPublicId);

    // Deactivating a POS with a running session is refused.
    const deactivate = await gql(
      `mutation($id: String!) { updatePos(publicId: $id, input: { isActive: false }) { isActive } }`,
      { id: posPublicId },
      managerToken,
    );
    expect(deactivate.body.errors?.[0]?.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'isActive' },
    });

    // Another cashier cannot close this session.
    const foreign = await gql(
      `mutation($id: String!) { startCashClosing(posSessionPublicId: $id) { status } }`,
      { id: posSessionPublicId },
      otherCashierToken,
    );
    expect(foreign.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');
  });

  it('starts closing with USD/VES separated, enforces authorization on excess diff, serializes concurrent confirmations, and returns report', async () => {
    const START = `
      mutation($id: String!) {
        startCashClosing(posSessionPublicId: $id) {
          posSessionPublicId status pendingPaymentsCount
          lines { paymentMethodCode currencyCode expectedAmount }
        }
      }
    `;
    const CONFIRM = `
      mutation($input: ConfirmCashClosingInput!) {
        confirmCashClosing(input: $input) {
          posSessionPublicId status differenceAuthorizedBy differenceAuthorizationReason
          lines { paymentMethodCode currencyCode expectedAmount countedAmount differenceAmount }
        }
      }
    `;
    const REPORT = `
      query($id: String!) {
        cashClosingReport(posSessionPublicId: $id) {
          posSessionPublicId status differenceAuthorizedBy differenceAuthorizationReason
          lines { paymentMethodCode currencyCode expectedAmount countedAmount differenceAmount }
        }
      }
    `;

    // 1. Cashier starts closing -> CLOSING_CONTROL with USD and VES separated
    const preview = await gql(START, { id: posSessionPublicId }, cashierToken).expect(200);
    expect(preview.body.errors).toBeUndefined();
    expect(preview.body.data.startCashClosing.status).toBe('CLOSING_CONTROL');
    expect(preview.body.data.startCashClosing.lines).toEqual([
      { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', expectedAmount: '100.00' },
      { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', expectedAmount: '2500.00' },
    ]);

    // 2. Cashier declares $90.00 USD (-$10 shortage > $1 tolerance) without auth -> DIFFERENCE_AUTHORIZATION_REQUIRED
    const noAuth = await gql(
      CONFIRM,
      {
        input: {
          posSessionPublicId,
          lines: [
            { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', countedAmount: '90.00' },
            { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', countedAmount: '2500.00' },
          ],
        },
      },
      cashierToken,
    );
    expect(noAuth.body.errors?.[0]?.extensions?.code).toBe(
      'DIFFERENCE_AUTHORIZATION_REQUIRED',
    );

    // 3. Two concurrent authorized confirmations by GERENTE: exactly ONE wins
    const authInput = {
      posSessionPublicId,
      lines: [
        { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', countedAmount: '90.00' },
        { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', countedAmount: '2500.00' },
      ],
      authorization: { reason: 'Faltante de $10 verificado por gerencia' },
    };
    const [r1, r2] = await Promise.all([
      gql(CONFIRM, { input: authInput }, managerToken),
      gql(CONFIRM, { input: authInput }, managerToken),
    ]);
    const outcomes = [r1.body, r2.body];
    const ok = outcomes.filter((o) => !o.errors);
    const conflicts = outcomes.filter(
      (o) => o.errors?.[0]?.extensions?.code === 'CONFLICT',
    );
    expect(ok).toHaveLength(1);
    expect(conflicts).toHaveLength(1);
    expect(ok[0].data.confirmCashClosing.status).toBe('CLOSED_WITH_DIFFERENCE');

    // 4. cashClosingReport returns authorizer, reason, and per-line differences
    const rep = await gql(REPORT, { id: posSessionPublicId }, managerToken).expect(200);
    expect(rep.body.errors).toBeUndefined();
    expect(rep.body.data.cashClosingReport).toMatchObject({
      posSessionPublicId,
      status: 'CLOSED_WITH_DIFFERENCE',
      differenceAuthorizedBy: String(managerUserId),
      differenceAuthorizationReason: 'Faltante de $10 verificado por gerencia',
    });
    const usdLine = rep.body.data.cashClosingReport.lines.find(
      (l: { currencyCode: string }) => l.currencyCode === 'USD',
    );
    expect(usdLine.differenceAmount).toBe('-10.00');
  });
});
