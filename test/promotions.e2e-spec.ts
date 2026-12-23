import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser } from './helpers/auth-e2e.helper.js';

describe('Promotions, Business Contact & Marketing Consent (SC-03 e2e)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = Date.now().toString(36);
  const createdUserIds: bigint[] = [];
  const createdPromotionIds: bigint[] = [];

  let managerToken = '';
  let vendorToken = '';
  let customerToken = '';
  let productId = 0n;
  let productPriceUsd = 0;

  const gql = (query: string, variables: Record<string, unknown> = {}, bearer?: string) => {
    let req = request(app.getHttpServer()).post('/graphql').send({ query, variables });
    if (bearer) req = req.set('Authorization', `Bearer ${bearer}`);
    return req;
  };

  async function createStaffUser(username: string, roleCode: string) {
    const password = 'clave-de-prueba-1';
    const passwordHash = await app.get(PasswordHasher).hash(password);
    const user = await prisma.user.create({
      data: {
        username,
        email: `${username}@example.test`,
        fullName: username,
        isActive: true,
        userSecurity: { create: { passwordHash, emailVerifiedAt: new Date() } },
      },
      select: { id: true, publicId: true },
    });
    createdUserIds.push(user.id);
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode }, select: { id: true } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    await app.get(RbacService).invalidateUser(user.publicId);

    const loginRes = await gql(
      `mutation($input: LoginInput!) { login(input: $input) { accessToken } }`,
      { input: { login: username, password } },
    ).expect(200);
    return { token: loginRes.body.data.login.accessToken as string, id: user.id };
  }

  async function createCustomerUser(username: string) {
    const signed = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: username,
      password: 'clave-de-prueba-1',
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { username },
      select: { id: true },
    });
    createdUserIds.push(user.id);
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

    const mgr = await createStaffUser(`promo-ger-${s}`, 'GERENTE');
    const ven = await createStaffUser(`promo-ven-${s}`, 'VENDEDOR');
    const cli = await createCustomerUser(`promo-cli-${s}`);
    managerToken = mgr.token;
    vendorToken = ven.token;
    customerToken = cli.token;

    const product = await prisma.product.findFirstOrThrow({
      where: { isActive: true, priceUsd: { gt: 2 } },
      select: { id: true, priceUsd: true },
    });
    productId = product.id;
    productPriceUsd = Number(product.priceUsd);
  });

  afterAll(async () => {
    if (createdPromotionIds.length > 0) {
      await prisma.promotionLine.deleteMany({ where: { promotionId: { in: createdPromotionIds } } });
      await prisma.promotion.deleteMany({ where: { id: { in: createdPromotionIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.updateMany({
        where: { id: { in: createdUserIds } },
        data: { isActive: false },
      });
    }
    await app.close();
  });

  it('exposes activePromotions and businessContact publicly, manages promotions with RBAC, and hides withdrawn promotions', async () => {
    const ACTIVE = `{ activePromotions { publicId name lines { originalPriceUsd promotionalPriceUsd promotionalPriceVes discountPercentage product { publicId name } } } }`;
    const CONTACT = `{ businessContact { phone email address } }`;
    const CREATE = `mutation($input: CreatePromotionInput!) { createPromotion(input: $input) { id publicId name isActive } }`;
    const ADD_LINE = `mutation($id: BigInt!, $input: AddPromotionLineInput!) { addPromotionLine(promotionId: $id, input: $input) { id promotionalPriceUsd discountPercentage } }`;
    const WITHDRAW = `mutation($id: BigInt!) { withdrawPromotion(id: $id) { id isActive } }`;

    // Public businessContact works without a token
    const contactRes = await gql(CONTACT).expect(200);
    expect(contactRes.body.errors).toBeUndefined();
    expect(contactRes.body.data.businessContact).toMatchObject({
      phone: expect.any(String),
      email: expect.any(String),
      address: expect.any(String),
    });

    const startDate = new Date(Date.now() - 3_600_000).toISOString();
    const endDate = new Date(Date.now() + 7 * 86_400_000).toISOString();

    // VENDEDOR cannot create promotions
    const forbidden = await gql(
      CREATE,
      { input: { name: `Denegada ${s}`, startDate, endDate } },
      vendorToken,
    );
    expect(forbidden.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

    // GERENTE creates a promotion and adds a product line at 80% of original price
    const created = await gql(
      CREATE,
      { input: { name: `Promo ${s}`, description: 'Descuento especial', startDate, endDate } },
      managerToken,
    ).expect(200);
    expect(created.body.errors).toBeUndefined();
    const promoId = BigInt(created.body.data.createPromotion.id);
    const promoPublicId = created.body.data.createPromotion.publicId as string;
    createdPromotionIds.push(promoId);

    const promoPrice = (productPriceUsd * 0.8).toFixed(2);
    const lineRes = await gql(
      ADD_LINE,
      { id: String(promoId), input: { productId: String(productId), promotionalPriceUsd: promoPrice } },
      managerToken,
    ).expect(200);
    expect(lineRes.body.errors).toBeUndefined();
    expect(lineRes.body.data.addPromotionLine.promotionalPriceUsd).toBe(promoPrice);

    // Duplicate product in same promotion returns CONFLICT
    const dupLine = await gql(
      ADD_LINE,
      { id: String(promoId), input: { productId: String(productId), promotionalPriceUsd: promoPrice } },
      managerToken,
    );
    expect(dupLine.body.errors?.[0]?.extensions?.code).toBe('CONFLICT');

    // Public activePromotions (no token) returns the new promotion
    const pubActive = await gql(ACTIVE).expect(200);
    expect(pubActive.body.errors).toBeUndefined();
    const found = pubActive.body.data.activePromotions.find(
      (p: { publicId: string }) => p.publicId === promoPublicId,
    );
    expect(found).toBeDefined();
    expect(found.lines).toHaveLength(1);

    // Withdrawing removes it immediately from activePromotions
    const withdrawn = await gql(WITHDRAW, { id: String(promoId) }, managerToken).expect(200);
    expect(withdrawn.body.data.withdrawPromotion.isActive).toBe(false);

    const afterWithdraw = await gql(ACTIVE).expect(200);
    expect(
      afterWithdraw.body.data.activePromotions.some(
        (p: { publicId: string }) => p.publicId === promoPublicId,
      ),
    ).toBe(false);
  });

  it('manages customer marketing consent with timestamp, idempotency, and auth guard', async () => {
    const MY_CONSENT = `{ myMarketingConsent { acceptsMarketingContact updatedAt } }`;
    const SET_CONSENT = `mutation($accepts: Boolean!) { setMarketingConsent(accepts: $accepts) { acceptsMarketingContact updatedAt } }`;

    // Unauthenticated call is rejected
    const unauth = await gql(MY_CONSENT);
    expect(unauth.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');

    // Newly registered customer has a Partner (GC-04 trigger) and starts with consent = false
    const initial = await gql(MY_CONSENT, {}, customerToken).expect(200);
    expect(initial.body.data.myMarketingConsent).toEqual({
      acceptsMarketingContact: false,
      updatedAt: null,
    });

    const accepted = await gql(SET_CONSENT, { accepts: true }, customerToken).expect(200);
    expect(accepted.body.errors).toBeUndefined();
    expect(accepted.body.data.setMarketingConsent.acceptsMarketingContact).toBe(true);
    expect(accepted.body.data.setMarketingConsent.updatedAt).toBeTruthy();

    // Idempotent: repeating the same value does not overwrite updatedAt
    const firstTimestamp = accepted.body.data.setMarketingConsent.updatedAt;
    const idempotent = await gql(SET_CONSENT, { accepts: true }, customerToken).expect(200);
    expect(idempotent.body.data.setMarketingConsent.updatedAt).toBe(firstTimestamp);

    // Revoking consent flips back to false
    const revoked = await gql(SET_CONSENT, { accepts: false }, customerToken).expect(200);
    expect(revoked.body.errors).toBeUndefined();
    expect(revoked.body.data.setMarketingConsent.acceptsMarketingContact).toBe(false);
    expect(revoked.body.data.setMarketingConsent.updatedAt).toBeTruthy();
  });
});
