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

describe('After-Sales Warranty Claims (SC-01 e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);
  const createdUserIds: bigint[] = [];

  let managerToken = '';
  let customerToken = '';
  let otherCustomerToken = '';
  let saleLinePublicId = '';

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

    const mgr = await createUser(`as-ger-${s}`, 'GERENTE');
    const cli = await createUser(`as-cli-${s}`);
    const oth = await createUser(`as-oth-${s}`);
    managerToken = mgr.token;
    customerToken = cli.token;
    otherCustomerToken = oth.token;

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

    const product = await prisma.product.findFirstOrThrow({
      where: { isActive: true },
      select: { id: true, priceUsd: true },
    });

    // Seed a CONFIRMED, DELIVERED sale with 2 units for cli
    const now = new Date();
    const sale = await prisma.sale.create({
      data: {
        orderNumber: `AS-${s}`,
        customerId: cli.partnerId,
        sellerId: mgr.id,
        channel: 'COUNTER',
        status: 'CONFIRMED',
        currencyId: usd.id,
        rateId: rate.id,
        exchangeRateVes: rate.rateValue,
        subtotalUsd: product.priceUsd.mul(2),
        totalUsd: product.priceUsd.mul(2),
        totalVes: product.priceUsd.mul(2).mul(rate.rateValue),
        fulfillmentStatus: 'DELIVERED',
        confirmedAt: now,
        deliveredAt: now,
        saleLines: {
          create: [
            {
              productId: product.id,
              qty: '2.000',
              unitPriceUsd: product.priceUsd,
              unitPriceVes: product.priceUsd.mul(rate.rateValue).toFixed(2),
              subtotalUsd: product.priceUsd.mul(2),
              subtotalVes: product.priceUsd.mul(2).mul(rate.rateValue).toFixed(2),
            },
          ],
        },
      },
      include: { saleLines: true },
    });
    saleLinePublicId = sale.saleLines[0].publicId;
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

  const OPEN_CLAIM = `
    mutation($input: OpenWarrantyClaimInput!) {
      openWarrantyClaim(input: $input) {
        id publicId claimNumber status statusLabel claimedQty
      }
    }
  `;

  it('opens a claim idempotently, serializes concurrent claims against bought qty, and enforces ownership/RBAC', async () => {
    // 1. Foreign customer gets NOT_FOUND (someone else's sale line does not exist for them)
    const foreign = await gql(
      OPEN_CLAIM,
      {
        input: {
          publicId: randomUUID(),
          saleLinePublicId,
          claimedQty: '1',
          reason: 'Reclamo ajeno',
        },
      },
      otherCustomerToken,
    );
    expect(foreign.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');

    // 2. Owner opens claim for 1 unit (idempotent on retry)
    const c1Id = randomUUID();
    const first = await gql(
      OPEN_CLAIM,
      {
        input: {
          publicId: c1Id,
          saleLinePublicId,
          claimedQty: '1',
          reason: 'Pieza defectuosa',
          evidenceUrls: ['https://cdn.example.test/e1.jpg'],
        },
      },
      customerToken,
    ).expect(200);
    expect(first.body.errors).toBeUndefined();
    expect(first.body.data.openWarrantyClaim.status).toBe('UNDER_REVIEW');
    expect(first.body.data.openWarrantyClaim.statusLabel).toBe('En revisión');

    const retry = await gql(
      OPEN_CLAIM,
      {
        input: {
          publicId: c1Id,
          saleLinePublicId,
          claimedQty: '1',
          reason: 'Pieza defectuosa',
        },
      },
      customerToken,
    ).expect(200);
    expect(retry.body.data.openWarrantyClaim.id).toBe(
      first.body.data.openWarrantyClaim.id,
    );

    // The owner reads the claim; another customer gets NOT_FOUND
    const CLAIM_QUERY = `query($id: String!) { warrantyClaim(publicId: $id) { publicId status } }`;
    const ownClaim = await gql(CLAIM_QUERY, { id: c1Id }, customerToken);
    expect(ownClaim.body.data.warrantyClaim.publicId).toBe(c1Id);
    const foreignClaim = await gql(
      CLAIM_QUERY,
      { id: c1Id },
      otherCustomerToken,
    );
    expect(foreignClaim.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');

    // 3. Only 1 unit remains: two concurrent claims for 1 unit each -> ONLY ONE succeeds (RT-05)
    const [r1, r2] = await Promise.all([
      gql(
        OPEN_CLAIM,
        {
          input: {
            publicId: randomUUID(),
            saleLinePublicId,
            claimedQty: '1',
            reason: 'Segunda unidad defectuosa A',
          },
        },
        customerToken,
      ),
      gql(
        OPEN_CLAIM,
        {
          input: {
            publicId: randomUUID(),
            saleLinePublicId,
            claimedQty: '1',
            reason: 'Segunda unidad defectuosa B',
          },
        },
        customerToken,
      ),
    ]);
    const bodies = [r1.body, r2.body];
    expect(bodies.filter((b) => !b.errors)).toHaveLength(1);
    expect(
      bodies.filter((b) => b.errors?.[0]?.extensions?.code === 'CONFLICT'),
    ).toHaveLength(1);

    // 4. Owner lists myWarrantyClaims; staff lists warrantyClaims; customer denied warrantyClaims
    const mine = await gql(
      `{ myWarrantyClaims { publicId status statusLabel } }`,
      {},
      customerToken,
    ).expect(200);
    expect(mine.body.data.myWarrantyClaims.length).toBe(2);

    const denied = await gql(`{ warrantyClaims { publicId } }`, {}, customerToken);
    expect(denied.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    const staffList = await gql(
      `{ warrantyClaims(status: UNDER_REVIEW) { publicId status } }`,
      {},
      managerToken,
    ).expect(200);
    expect(staffList.body.errors).toBeUndefined();
  });
});
