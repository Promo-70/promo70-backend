import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import {
  deleteUsersWithPartners,
  registerVerifiedUser,
} from './helpers/auth-e2e.helper.js';

// GC-04: partner record for every user, partner CRUD and quotations, against the Dev database.
describe('Partners and quotations (e2e, GC-04)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `gc04${Date.now().toString(36)}`;
  const tokens = { ana: '', beto: '', vendedor: '', gerente: '' };
  const ids = { product: 0n, maker: 0n, supplier: 0n, warehouse: 0n };

  type Body = {
    data?: Record<string, any>;
    errors?: { message: string; extensions: Record<string, any> }[];
  };
  const gql = async (
    query: string,
    variables: Record<string, unknown>,
    token: string,
  ) =>
    (
      await request(app.getHttpServer())
        .post('/graphql')
        .set('Authorization', `Bearer ${token}`)
        .send({ query, variables })
    ).body as Body;
  const ok = async (
    query: string,
    variables: Record<string, unknown>,
    token: string,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };
  const errorOf = async (
    query: string,
    variables: Record<string, unknown>,
    token: string,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeDefined();
    return body.errors![0].extensions;
  };

  async function signUp(name: string, roleCode?: string) {
    const username = `${s}-${name}`;
    const signed = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: `Usuario ${name}`,
      password: 'clave-de-prueba-1',
    });
    if (roleCode) {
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
    }
    return signed.accessToken;
  }

  const REQUEST = `mutation($i: RequestQuoteInput!) { requestQuote(input: $i) {
    publicId orderNumber status customerId channel validUntil quoteExpired exchangeRateVes subtotalUsd totalUsd totalVes
    rate { effectiveDate } saleLines { qty unitPriceUsd unitPriceVes subtotalUsd subtotalVes } } }`;
  const CONVERT = `mutation($p: String!) { convertQuoteToOrder(publicId: $p) { publicId status totalUsd totalVes exchangeRateVes confirmedAt saleLines { unitPriceUsd unitPriceVes } } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    const category = await prisma.productCategory.findFirstOrThrow({
      select: { id: true },
    });
    const unit = await prisma.unitMeasure.findFirstOrThrow({
      select: { id: true },
    });
    ids.maker = (
      await prisma.manufacturer.create({ data: { name: `${s}-maker` } })
    ).id;
    ids.product = (
      await prisma.product.create({
        data: {
          internalSku: `${s.toUpperCase()}-1`,
          oemCode: 'OEM-GC04',
          name: 'Pastilla de freno',
          categoryId: category.id,
          unitMeasureId: unit.id,
          manufacturerId: ids.maker,
          priceUsd: '12.50',
          costUsd: '6.00',
        },
      })
    ).id;
    // Converting a quotation reserves its units (GC-05): stock on a sellable shelf.
    ids.warehouse = (
      await prisma.warehouse.create({
        data: { code: s.toUpperCase().slice(0, 20), name: 'Almacén e2e' },
      })
    ).id;
    const shelf = await prisma.stockLocation.create({
      data: {
        warehouseId: ids.warehouse,
        code: `${s}-A`,
        name: 'Estante e2e',
        locationType: 'INTERNAL',
      },
    });
    await prisma.stockQuant.create({
      data: { productId: ids.product, locationId: shelf.id, qtyOnHand: '10' },
    });

    tokens.ana = await signUp('ana');
    tokens.beto = await signUp('beto');
    tokens.vendedor = await signUp('vendedor', 'VENDEDOR');
    tokens.gerente = await signUp('gerente', 'GERENTE');
  }, 120_000);

  afterAll(async () => {
    if (prisma) {
      const users = await prisma.user.findMany({
        where: { username: { startsWith: `${s}-` } },
        select: { id: true, partnerId: true },
      });
      const partnerIds = users.flatMap((u) =>
        u.partnerId ? [u.partnerId] : [],
      );
      const sales = (
        await prisma.sale.findMany({
          where: { customerId: { in: partnerIds } },
          select: { id: true },
        })
      ).map((x) => x.id);
      await prisma.stockReservation.deleteMany({
        where: { saleId: { in: sales } },
      });
      await prisma.saleLine.deleteMany({ where: { saleId: { in: sales } } });
      await prisma.sale.deleteMany({ where: { id: { in: sales } } });
      await prisma.stockQuant.deleteMany({
        where: { productId: ids.product || -1n },
      });
      await prisma.stockLocation.deleteMany({
        where: { warehouseId: ids.warehouse || -1n },
      });
      await prisma.warehouse.deleteMany({
        where: { id: ids.warehouse || -1n },
      });
      await prisma.product.deleteMany({ where: { id: ids.product || -1n } });
      await prisma.manufacturer.deleteMany({ where: { id: ids.maker || -1n } });
      await prisma.partner.deleteMany({
        where: { taxId: { in: [`J${s.length}0000001`, 'J987654321'] } },
      });
      await prisma.userRole.deleteMany({
        where: { userId: { in: users.map((u) => u.id) } },
      });
      await prisma.userSecurity.deleteMany({
        where: { userId: { in: users.map((u) => u.id) } },
      });
      await deleteUsersWithPartners(
        prisma,
        users.map((u) => u.id),
      );
      await prisma.priceList.deleteMany({
        where: { code: { startsWith: s.toUpperCase() } },
      });
    }
    await app?.close();
  }, 120_000);

  it('every new user gets a customer partner record they can complete', async () => {
    const me = await ok(
      `{ me { partnerId } myPartner { id name email partnerType taxId } }`,
      {},
      tokens.ana,
    );
    expect(me.me.partnerId).toEqual(expect.any(String));
    expect(me.myPartner).toMatchObject({
      id: me.me.partnerId,
      name: 'Usuario ana',
      email: `${s}-ana@example.test`,
      partnerType: 'CUSTOMER',
      taxId: null,
    });
    const updated = await ok(
      `mutation($i: MyPartnerUpdateInput!) { updateMyPartner(input: $i) { taxId phone creditLimitUsd } }`,
      { i: { taxId: 'v-12.345.678', phone: '0414-0000000' } },
      tokens.ana,
    );
    expect(updated.updateMyPartner).toMatchObject({
      taxId: 'V12345678',
      phone: '0414-0000000',
      creditLimitUsd: '0',
    });
    // A customer has no access to the partner list.
    expect((await errorOf(`{ partners { id } }`, {}, tokens.ana)).code).toBe(
      'FORBIDDEN',
    );
  });

  it('staff manage partners: credit needs partners.credit.update and a used partner is not deleted', async () => {
    const CREATE = `mutation($i: PartnerCreateInput!) { createPartner(input: $i) { id taxId partnerType customerCategory creditLimitUsd supplierLeadTimeDays } }`;
    const supplier = (
      await ok(
        CREATE,
        {
          i: {
            taxId: 'J-98765432-1',
            name: `Proveedor ${s}`,
            partnerType: 'SUPPLIER',
            supplierLeadTimeDays: 5,
          },
        },
        tokens.vendedor,
      )
    ).createPartner;
    ids.supplier = BigInt(supplier.id);
    expect(supplier).toMatchObject({
      taxId: 'J987654321',
      partnerType: 'SUPPLIER',
      customerCategory: null,
      creditLimitUsd: '0',
    });

    expect(
      (
        await errorOf(
          `mutation($id: BigInt!) { updatePartner(id: $id, input: { creditLimitUsd: "100" }) { id } }`,
          { id: supplier.id },
          tokens.vendedor,
        )
      ).code,
    ).toBe('VAL-001'); // a supplier has no credit as customer
    const ana = (await ok(`{ myPartner { id } }`, {}, tokens.ana)).myPartner.id;
    expect(
      (
        await errorOf(
          `mutation($id: BigInt!) { updatePartner(id: $id, input: { creditLimitUsd: "100" }) { id } }`,
          { id: ana },
          tokens.vendedor,
        )
      ).code,
    ).toBe('FORBIDDEN');
    // AF-01: a customer's credit limit changes only with setCustomerCredit (permission + reason).
    expect(
      await errorOf(
        `mutation($id: BigInt!) { updatePartner(id: $id, input: { creditLimitUsd: "100", customerCategory: "WORKSHOP_MECHANIC" }) { id } }`,
        { id: ana },
        tokens.gerente,
      ),
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'creditLimitUsd', reason: 'INVALID' },
    });
    const raised = await ok(
      `mutation($id: BigInt!) { updatePartner(id: $id, input: { creditLimitUsd: "0", customerCategory: "WORKSHOP_MECHANIC" }) { creditLimitUsd customerCategory } }`,
      { id: ana },
      tokens.gerente,
    );
    expect(raised.updatePartner).toEqual({
      creditLimitUsd: '0',
      customerCategory: 'WORKSHOP_MECHANIC',
    });

    const listed = await ok(
      `{ partners(filter: { partnerType: "SUPPLIER", search: "${s}" }) { id } }`,
      {},
      tokens.vendedor,
    );
    expect(listed.partners.map((p: { id: string }) => p.id)).toEqual([
      supplier.id,
    ]);
    expect(
      (
        await errorOf(
          `mutation($id: BigInt!) { deletePartner(id: $id) { id } }`,
          { id: ana },
          tokens.gerente,
        )
      ).code,
    ).toBe('CONFLICT');
    expect(
      (
        await errorOf(
          `mutation($id: BigInt!) { deletePartner(id: $id) { id } }`,
          { id: supplier.id },
          tokens.vendedor,
        )
      ).code,
    ).toBe('FORBIDDEN');
    await ok(
      `mutation($id: BigInt!) { deletePartner(id: $id) { id } }`,
      { id: supplier.id },
      tokens.gerente,
    );
  });

  it('a customer quotes in both currencies, converts with the quoted prices and rate, and the order reserves its units', async () => {
    const publicId = randomUUID();
    const quote = (
      await ok(
        REQUEST,
        {
          i: {
            publicId,
            lines: [{ productId: ids.product.toString(), qty: '2' }],
          },
        },
        tokens.beto,
      )
    ).requestQuote;
    expect(quote).toMatchObject({
      status: 'QUOTATION',
      channel: 'WEB',
      quoteExpired: false,
      subtotalUsd: '25',
    });
    expect(quote.saleLines[0]).toMatchObject({
      qty: '2',
      unitPriceUsd: '12.5',
      subtotalUsd: '25',
    });
    expect(quote.rate.effectiveDate).toEqual(expect.any(String));
    expect(new Date(quote.validUntil).getTime()).toBeGreaterThan(Date.now());

    // The same publicId returns the same quotation.
    const again = (
      await ok(
        REQUEST,
        {
          i: {
            publicId,
            lines: [{ productId: ids.product.toString(), qty: '2' }],
          },
        },
        tokens.beto,
      )
    ).requestQuote;
    expect(again.orderNumber).toBe(quote.orderNumber);

    // Someone else cannot see or convert it; staff can see it.
    expect(
      (
        await errorOf(
          `query($p: String!) { quote(publicId: $p) { publicId } }`,
          { p: publicId },
          tokens.ana,
        )
      ).code,
    ).toBe('NOT_FOUND');
    expect((await errorOf(CONVERT, { p: publicId }, tokens.ana)).code).toBe(
      'NOT_FOUND',
    );
    expect(
      (
        await ok(
          `query($p: String!) { quote(publicId: $p) { publicId } }`,
          { p: publicId },
          tokens.vendedor,
        )
      ).quote.publicId,
    ).toBe(publicId);
    expect(
      (await ok(`{ myQuotes { publicId } }`, {}, tokens.beto)).myQuotes.map(
        (q: { publicId: string }) => q.publicId,
      ),
    ).toContain(publicId);

    // A new rate after quoting does not change the order.
    const order = (await ok(CONVERT, { p: publicId }, tokens.beto))
      .convertQuoteToOrder;
    expect(order).toMatchObject({
      status: 'CONFIRMED',
      totalUsd: quote.totalUsd,
      totalVes: quote.totalVes,
      exchangeRateVes: quote.exchangeRateVes,
      saleLines: [
        {
          unitPriceUsd: quote.saleLines[0].unitPriceUsd,
          unitPriceVes: quote.saleLines[0].unitPriceVes,
        },
      ],
    });
    const sale = await prisma.sale.findUniqueOrThrow({
      where: { publicId },
      select: { id: true },
    });
    expect(
      await prisma.stockReservation.count({
        where: { saleId: sale.id, status: 'ACTIVE' },
      }),
    ).toBe(1);
  });

  it('an expired quotation is refused with an offer to quote again', async () => {
    const publicId = randomUUID();
    await ok(
      REQUEST,
      {
        i: {
          publicId,
          lines: [{ productId: ids.product.toString(), qty: '1' }],
        },
      },
      tokens.beto,
    );
    await prisma.sale.update({
      where: { publicId },
      data: { validUntil: new Date(Date.now() - 60_000) },
    });
    const error = await errorOf(CONVERT, { p: publicId }, tokens.beto);
    expect(error).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'validUntil', requote: true, quotePublicId: publicId },
    });
    const fresh = (
      await ok(
        `mutation($p: String!, $n: String) { requote(publicId: $p, newPublicId: $n) { status quoteExpired totalUsd } }`,
        { p: publicId, n: randomUUID() },
        tokens.beto,
      )
    ).requote;
    expect(fresh).toMatchObject({
      status: 'QUOTATION',
      quoteExpired: false,
      totalUsd: '12.5',
    });
  });

  it('a user with sales.priceList.override quotes with another list compatible with the customer', async () => {
    const S = s.toUpperCase();
    const ana = await prisma.user.findUniqueOrThrow({
      where: { username: `${s}-ana` },
      select: { partnerId: true },
    });
    const author = await prisma.user.findUniqueOrThrow({
      where: { username: `${s}-gerente` },
      select: { id: true },
    });
    // Assigned to Ana (her default), allowed for FLEET (her category) and not allowed for her.
    const own = await prisma.priceList.create({
      data: { code: `${S}-L0`, name: 'Asignada e2e', createdBy: author.id },
    });
    const CREATE = `mutation($d: PriceListCreateInput!) { createPriceList(data: $d) { id allowedCustomerCategories } }`;
    const fleet = (
      await ok(
        CREATE,
        {
          d: {
            code: `${S}-L1`,
            name: 'Flota e2e',
            defaultAdjustmentPct: '-10',
            allowedCustomerCategories: ['FLEET', 'FLEET'],
          },
        },
        tokens.gerente,
      )
    ).createPriceList;
    expect(fleet.allowedCustomerCategories).toEqual(['FLEET']);
    const other = (
      await ok(
        CREATE,
        {
          d: {
            code: `${S}-L2`,
            name: 'Taller e2e',
            defaultAdjustmentPct: '-30',
            allowedCustomerCategories: ['WORKSHOP_MECHANIC'],
          },
        },
        tokens.gerente,
      )
    ).createPriceList;
    await prisma.partner.update({
      where: { id: ana.partnerId! },
      data: { priceListId: own.id, customerCategory: 'FLEET' },
    });

    const OPTIONS = `query($c: BigInt!) { customerPriceLists(customerId: $c) { isDefault priceList { id code } } }`;
    const options = (
      await ok(OPTIONS, { c: ana.partnerId!.toString() }, tokens.gerente)
    ).customerPriceLists as { isDefault: boolean; priceList: { id: string } }[];
    expect(options[0]).toMatchObject({
      isDefault: true,
      priceList: { id: own.id.toString() },
    });
    const offered = options.map((o) => o.priceList.id);
    expect(offered).toContain(fleet.id);
    expect(offered).not.toContain(other.id);
    expect(
      (
        await errorOf(
          OPTIONS,
          { c: ana.partnerId!.toString() },
          tokens.vendedor,
        )
      ).code,
    ).toBe('FORBIDDEN');

    const quote = (i: Record<string, unknown>, token: string) =>
      gql(
        `mutation($i: RequestQuoteInput!) { requestQuote(input: $i) { priceListId saleLines { unitPriceUsd } } }`,
        {
          i: {
            publicId: randomUUID(),
            customerId: ana.partnerId!.toString(),
            lines: [{ productId: ids.product.toString(), qty: '1' }],
            ...i,
          },
        },
        token,
      );
    // Default: the assigned list, at the base price.
    expect((await quote({}, tokens.gerente)).data?.requestQuote).toMatchObject({
      priceListId: own.id.toString(),
      saleLines: [{ unitPriceUsd: '12.5' }],
    });
    // Chosen: the FLEET list, 10 % off.
    expect(
      (await quote({ priceListId: fleet.id }, tokens.gerente)).data
        ?.requestQuote,
    ).toMatchObject({
      priceListId: fleet.id,
      saleLines: [{ unitPriceUsd: '11.25' }],
    });
    // A seller without the permission, and a list not allowed for her category.
    expect(
      (await quote({ priceListId: fleet.id }, tokens.vendedor)).errors?.[0]
        .extensions.code,
    ).toBe('FORBIDDEN');
    expect(
      (await quote({ priceListId: other.id }, tokens.gerente)).errors?.[0]
        .extensions,
    ).toMatchObject({ code: 'VAL-001', details: { field: 'priceListId' } });
  });
});
