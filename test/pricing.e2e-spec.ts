import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import {
  RATE_SOURCE,
  type RateSource,
} from './../src/pricing/bcv-rate.source.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser, deleteUsersWithPartners } from './helpers/auth-e2e.helper.js';

// GC-01: official rate (insert-only, audited, public current rate) and the price/cost permission.
// The BCV page is replaced by a fake: these tests do not depend on www.bcv.org.ve being up.
describe(
  'Official rate and product prices (e2e, GC-01)',
  { timeout: 120_000 },
  () => {
    let app: INestApplication<App>;
    let prisma: PrismaService;
    const s = `gc01${Date.now().toString(36)}`;
    const tokens = { gerente: '', catalogo: '', vendedor: '' };
    const ids = { gerente: 0n, product: '', categoryId: 0n };
    // A future "Fecha Valor", as the BCV publishes it the afternoon before
    const bcvDate = new Date(Date.UTC(2099, 0, 2, 4));
    const fakeBcv: RateSource = {
      fetchUsdRate: () =>
        Promise.resolve({ value: '999.123456', effectiveDate: bcvDate }),
    };

    const gql = async (
      query: string,
      variables: Record<string, unknown> = {},
      token: string | false = tokens.gerente,
    ) => {
      let req = request(app.getHttpServer())
        .post('/graphql')
        .send({ query, variables });
      if (token) req = req.set('Authorization', `Bearer ${token}`);
      return (await req).body as {
        data?: Record<string, any>;
        errors?: { message: string; extensions: Record<string, any> }[];
      };
    };
    const ok = async (
      query: string,
      variables: Record<string, unknown> = {},
      token: string | false = tokens.gerente,
    ) => {
      const body = await gql(query, variables, token);
      expect(body.errors).toBeUndefined();
      return body.data!;
    };
    const errorOf = async (
      query: string,
      variables: Record<string, unknown> = {},
      token: string | false = tokens.gerente,
    ) => {
      const body = await gql(query, variables, token);
      expect(body.errors).toBeDefined();
      return body.errors![0].extensions;
    };

    async function signUpAs(name: string, roleCode: string) {
      const username = `${s}-${name}`;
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
      const role = await prisma.role.findUniqueOrThrow({
        where: { code: roleCode },
        select: { id: true },
      });
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      await app.get(RbacService).invalidateUser(user.publicId);
      return { token: signed.accessToken, id: user.id };
    }

    const REGISTER = `mutation($i: RegisterRateInput!) { registerRate(input: $i) { created rate { id publicId rateValue effectiveDate registeredBy } } }`;
    const CURRENT = `{ currentRate { rateValue effectiveDate } }`;
    const UPDATE_PRODUCT = `mutation($id: BigInt!, $d: ProductUpdateInput!) { updateProduct(id: $id, data: $d) { id name priceUsd } }`;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PasswordHasher)
        .useValue(new PasswordHasher({ logN: 10 }))
        .overrideProvider(RATE_SOURCE)
        .useValue(fakeBcv)
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
      prisma = app.get(PrismaService);

      const gerente = await signUpAs('gerente', 'GERENTE');
      tokens.gerente = gerente.token;
      ids.gerente = gerente.id;
      tokens.catalogo = (await signUpAs('catalogo', 'CATALOGO')).token;
      tokens.vendedor = (await signUpAs('vendedor', 'VENDEDOR')).token;

      const [unit, manufacturer] = await Promise.all([
        prisma.unitMeasure.findFirstOrThrow({ select: { id: true } }),
        prisma.manufacturer.findFirstOrThrow({ select: { id: true } }),
      ]);
      const category = await prisma.productCategory.create({
        data: { name: `Precios ${s}`, slug: `precios-${s}` },
      });
      ids.categoryId = category.id;
      const product = await ok(
        `mutation($d: ProductCreateInput!) { createProduct(data: $d) { id } }`,
        {
          d: {
            categoryId: String(category.id),
            unitMeasureId: String(unit.id),
            manufacturerId: String(manufacturer.id),
            oemCode: `${s}P`,
            internalSku: `${s}-P`,
            name: 'Filtro de prueba',
            priceUsd: '10.00',
          },
        },
        tokens.catalogo,
      );
      ids.product = product.createProduct.id;
    }, 120_000);

    afterAll(async () => {
      if (prisma) {
        const users = await prisma.user.findMany({
          where: { username: { startsWith: `${s}-` } },
          select: { id: true },
        });
        const userIds = users.map((u) => u.id);
        await prisma.rate.deleteMany({
          where: { registeredBy: { in: userIds } },
        });
        if (ids.product)
          await prisma.product.deleteMany({
            where: { id: BigInt(ids.product) },
          });
        if (ids.categoryId)
          await prisma.productCategory.deleteMany({
            where: { id: ids.categoryId },
          });
        // Every user has a partner record (GC-04): unlink the test list, delete it, then the users and their records.
        await prisma.partner.updateMany({
          where: { taxId: s },
          data: { priceListId: null },
        });
        await prisma.priceList.deleteMany({ where: { code: s.toUpperCase() } });
        const emails = (
          await prisma.user.findMany({
            where: { id: { in: userIds } },
            select: { email: true },
          })
        ).map((u) => u.email);
        await prisma.userRole.deleteMany({
          where: { userId: { in: userIds } },
        });
        await prisma.userSecurity.deleteMany({
          where: { userId: { in: userIds } },
        });
        await deleteUsersWithPartners(prisma, userIds);
        // Users with audit rows are kept (deactivated) with their partner record (PL-03).
        await prisma.partner.deleteMany({
          where: {
            OR: [{ taxId: s }, { email: { in: emails } }],
            users: { none: {} },
          },
        });
      }
      await app?.close();
    }, 120_000);

    it('only users with pricing.rate.register can register the rate', async () => {
      const input = { i: { rateValue: '100' } };
      expect((await errorOf(REGISTER, input, false)).code).toBe(
        'UNAUTHENTICATED',
      );
      expect((await errorOf(REGISTER, input, tokens.vendedor)).code).toBe(
        'FORBIDDEN',
      );
      expect((await errorOf(REGISTER, input, tokens.catalogo)).code).toBe(
        'FORBIDDEN',
      );
      expect(
        (
          await errorOf(
            `mutation { syncBcvRate { created } }`,
            {},
            tokens.vendedor,
          )
        ).code,
      ).toBe('FORBIDDEN');
      expect(await errorOf(REGISTER, { i: { rateValue: '0' } })).toMatchObject({
        code: 'VAL-001',
        details: { field: 'rateValue', reason: 'INVALID' },
      });
    });

    it('a registered rate applies at once: public current rate, bolivar prices in the search, audit entry', async () => {
      const effectiveDate = new Date(Date.now() - 1000).toISOString();
      const { registerRate } = await ok(REGISTER, {
        i: { rateValue: '123.456789', effectiveDate },
      });
      expect(registerRate).toMatchObject({
        created: true,
        rate: { rateValue: '123.456789', registeredBy: String(ids.gerente) },
      });

      expect((await ok(CURRENT, {}, false)).currentRate).toEqual({
        rateValue: '123.456789',
        effectiveDate,
      });
      const search = await ok(
        `query($c: String) { searchByCode(code: $c) { items { price { usd ves rateDate } } } }`,
        { c: `${s}P` },
        false,
      );
      expect(search.searchByCode.items[0].price).toEqual({
        usd: '10.00',
        ves: '1234.57',
        rateDate: effectiveDate,
      });

      const entry = await prisma.auditLog.findFirstOrThrow({
        where: { entityPublicId: registerRate.rate.publicId },
      });
      expect(entry).toMatchObject({
        action: 'CREATE',
        entityName: 'Rate',
        userId: ids.gerente,
        oldValues: null,
      });
      expect(entry.newValues).toMatchObject({ rateValue: '123.456789' });

      // Same value again: nothing new. Another value for that date: CONFLICT.
      const again = await ok(REGISTER, {
        i: { rateValue: '123.456789', effectiveDate },
      });
      expect(again.registerRate).toMatchObject({
        created: false,
        rate: { id: registerRate.rate.id },
      });
      expect(
        await errorOf(REGISTER, { i: { rateValue: '130', effectiveDate } }),
      ).toMatchObject({
        code: 'CONFLICT',
        details: { field: 'effectiveDate' },
      });
      expect(
        await prisma.rate.count({
          where: { effectiveDate: new Date(effectiveDate) },
        }),
      ).toBe(1);
    });

    it('the BCV sync saves the next-day rate without changing the one in force until that date', async () => {
      const { syncBcvRate } = await ok(
        `mutation { syncBcvRate { created rate { rateValue effectiveDate registeredBy } } }`,
      );
      expect(syncBcvRate).toEqual({
        created: true,
        rate: {
          rateValue: '999.123456',
          effectiveDate: bcvDate.toISOString(),
          registeredBy: String(ids.gerente),
        },
      });
      expect(
        (await ok(`mutation { syncBcvRate { created } }`)).syncBcvRate.created,
      ).toBe(false);
      expect((await ok(CURRENT, {}, false)).currentRate.rateValue).toBe(
        '123.456789',
      );

      // Newest effective date first. Dev also holds the real BCV rates the scheduler saved (one may
      // be for tomorrow), so only the order of this spec's two rates is checked.
      const history = await ok(`{ rates(take: 10) { rateValue } }`);
      const values = history.rates.map((r: { rateValue: string }) => r.rateValue);
      expect(values[0]).toBe('999.123456');
      expect(values).toContain('123.456789');
    });

    it('a manager can correct or delete a rate typed by hand; other roles cannot', async () => {
      const effectiveDate = new Date(Date.UTC(2098, 5, 1, 4)).toISOString();
      const { registerRate } = await ok(REGISTER, {
        i: { rateValue: '500', effectiveDate },
      });
      const id = registerRate.rate.id;
      const UPDATE = `mutation($id: BigInt!, $i: UpdateRateInput!) { updateRate(id: $id, input: $i) { id rateValue effectiveDate } }`;
      const DELETE = `mutation($id: BigInt!) { deleteRate(id: $id) { id } }`;

      expect(
        (
          await errorOf(
            UPDATE,
            { id, i: { rateValue: '510' } },
            tokens.vendedor,
          )
        ).code,
      ).toBe('FORBIDDEN');
      expect((await errorOf(DELETE, { id }, tokens.catalogo)).code).toBe(
        'FORBIDDEN',
      );

      expect(
        (await ok(UPDATE, { id, i: { rateValue: '510.25' } })).updateRate,
      ).toEqual({ id, rateValue: '510.25', effectiveDate });
      const change = await prisma.auditLog.findFirstOrThrow({
        where: { entityPublicId: registerRate.rate.publicId, action: 'UPDATE' },
      });
      expect(change).toMatchObject({ entityName: 'Rate', userId: ids.gerente });
      expect(change.oldValues).toMatchObject({ rateValue: '500' });
      expect(change.newValues).toMatchObject({ rateValue: '510.25' });

      // Cannot move it onto the date of the BCV rate saved by the previous test
      expect(
        await errorOf(UPDATE, {
          id,
          i: { effectiveDate: bcvDate.toISOString() },
        }),
      ).toMatchObject({
        code: 'CONFLICT',
        details: { field: 'effectiveDate' },
      });

      await ok(DELETE, { id });
      expect(await prisma.rate.count({ where: { id: BigInt(id) } })).toBe(0);
      const removal = await prisma.auditLog.findFirstOrThrow({
        where: { entityPublicId: registerRate.rate.publicId, action: 'DELETE' },
      });
      expect(removal.oldValues).toMatchObject({ rateValue: '510.25' });
      expect((await errorOf(DELETE, { id })).code).toBe('NOT_FOUND');
    });

    it('changing the price needs pricing.price.update; the rest of the product only the catalog role', async () => {
      expect(
        await errorOf(
          UPDATE_PRODUCT,
          { id: ids.product, d: { priceUsd: '12.00' } },
          tokens.catalogo,
        ),
      ).toMatchObject({
        code: 'FORBIDDEN',
        field: 'priceUsd',
      });
      expect(
        await errorOf(
          UPDATE_PRODUCT,
          { id: ids.product, d: { costUsd: '6.00' } },
          tokens.catalogo,
        ),
      ).toMatchObject({
        code: 'FORBIDDEN',
        field: 'costUsd',
      });
      const renamed = await ok(
        UPDATE_PRODUCT,
        {
          id: ids.product,
          d: { name: 'Filtro renombrado', priceUsd: '10.00' },
        },
        tokens.catalogo,
      );
      expect(renamed.updateProduct).toMatchObject({
        name: 'Filtro renombrado',
        priceUsd: '10',
      });

      const repriced = await ok(
        UPDATE_PRODUCT,
        { id: ids.product, d: { priceUsd: '12.00' } },
        tokens.gerente,
      );
      expect(repriced.updateProduct.priceUsd).toBe('12');
      const product = await prisma.product.findUniqueOrThrow({
        where: { id: BigInt(ids.product) },
        select: { publicId: true },
      });
      const change = await prisma.auditLog.findFirstOrThrow({
        where: {
          entityPublicId: product.publicId,
          action: 'UPDATE',
          userId: ids.gerente,
        },
      });
      expect(change.oldValues).toMatchObject({ priceUsd: '10' });
      expect(change.newValues).toMatchObject({ priceUsd: '12' });
    });
    it('productPrice: public price in both currencies, the customer list with a token (GC-02)', async () => {
      const PRICE = `query($p: ID!, $q: Float) { productPrice(productId: $p, quantity: $q) { usd ves rateValue rateDate quoteRequired quoteMessage } }`;
      const product = await prisma.product.findUniqueOrThrow({
        where: { id: BigInt(ids.product) },
        select: { id: true, publicId: true },
      });
      // The product costs 12.00 after the previous test; rate in force 123.456789
      expect(
        (await ok(PRICE, { p: product.publicId }, false)).productPrice,
      ).toEqual({
        usd: '12.00',
        ves: '1481.48',
        rateValue: '123.456789',
        rateDate: expect.any(String),
        quoteRequired: false,
        quoteMessage: null,
      });

      // A customer whose partner has a list: 10 % off, and 9.00 from 5 units
      const username = `${s}-cliente`;
      const signedCustomer = await registerVerifiedUser(app, prisma, {
        username,
        email: `${username}@example.test`,
        fullName: username,
        password: 'clave-de-prueba-1',
      });
      const customerToken = signedCustomer.accessToken;
      const priceList = await prisma.priceList.create({
        data: {
          code: s.toUpperCase(),
          name: `Lista ${s}`,
          defaultAdjustmentPct: '-10',
          createdBy: ids.gerente,
        },
      });
      await prisma.priceListRule.create({
        data: {
          priceListId: priceList.id,
          productId: product.id,
          minQty: '5',
          fixedPriceUsd: '9.00',
          createdBy: ids.gerente,
        },
      });
      const partner = await prisma.partner.create({
        data: {
          taxId: s,
          name: `Taller ${s}`,
          partnerType: 'CUSTOMER',
          priceListId: priceList.id,
        },
      });
      await prisma.user.update({
        where: { username },
        data: { partnerId: partner.id },
      });

      expect(
        (await ok(PRICE, { p: product.publicId }, customerToken)).productPrice,
      ).toMatchObject({ usd: '10.80', ves: '1333.33' });
      expect(
        (await ok(PRICE, { p: product.publicId, q: 5 }, customerToken))
          .productPrice,
      ).toMatchObject({ usd: '9.00', ves: '1111.11' });
      // Same query without the token: the public price
      expect(
        (await ok(PRICE, { p: product.publicId, q: 5 }, false)).productPrice
          .usd,
      ).toBe('12.00');

      expect(
        (await errorOf(PRICE, { p: product.publicId }, 'not-a-token')).code,
      ).toBe('UNAUTHENTICATED');
      expect(
        await errorOf(PRICE, { p: product.publicId, q: 0 }, false),
      ).toMatchObject({ code: 'VAL-001', details: { field: 'quantity' } });
      expect(
        (
          await errorOf(
            PRICE,
            { p: '01900000-0000-7000-8000-000000000000' },
            false,
          )
        ).code,
      ).toBe('NOT_FOUND');
    });
  },
);
