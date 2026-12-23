import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser, deleteUsersWithPartners } from './helpers/auth-e2e.helper.js';

// SE-05: reposition suggestions and purchase orders against the Dev database.
describe('Purchasing (e2e, SE-05)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `se05${Date.now().toString(36)}`;
  const tokens = { gerente: '', almacenista: '', vendedor: '' };
  const ids = {
    warehouse: 0n,
    location: 0n,
    category: 0n,
    product: 0n,
    supplier: 0n,
    usd: 0n,
  };
  const publicId = `01900000-0000-7000-8000-${Date.now().toString(16).padStart(12, '0').slice(-12)}`;

  type Body = {
    data?: Record<string, any>;
    errors?: { message: string; extensions: Record<string, any> }[];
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
    return (await req).body as Body;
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
    return signed.accessToken;
  }

  const SUGGESTIONS = `query($w: BigInt) { repositionSuggestions(warehouseId: $w) { productId available pending minQty maxQty rotationIndex suggestedQty } }`;
  const ISSUE = `mutation($i: IssuePurchaseOrderInput!) { issuePurchaseOrder(input: $i) { id publicId orderNumber status totalUsd createdBy } }`;
  const quantity = async () =>
    (
      await prisma.stockQuant.findMany({ where: { productId: ids.product } })
    ).reduce((sum, q) => sum + Number(q.qtyOnHand), 0);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    tokens.gerente = await signUpAs('gerente', 'GERENTE');
    tokens.almacenista = await signUpAs('almacenista', 'ALMACENISTA');
    tokens.vendedor = await signUpAs('vendedor', 'VENDEDOR');

    const [unit, manufacturer, usd] = await Promise.all([
      prisma.unitMeasure.findFirstOrThrow({ select: { id: true } }),
      prisma.manufacturer.findFirstOrThrow({ select: { id: true } }),
      prisma.currency.findUniqueOrThrow({
        where: { code: 'USD' },
        select: { id: true },
      }),
    ]);
    ids.usd = usd.id;
    ids.warehouse = (
      await prisma.warehouse.create({
        data: { code: s.slice(0, 20), name: `Almacén ${s}` },
      })
    ).id;
    ids.location = (
      await prisma.stockLocation.create({
        data: {
          warehouseId: ids.warehouse,
          code: s,
          name: 'Estante',
          locationType: 'INTERNAL',
        },
      })
    ).id;
    ids.category = (
      await prisma.productCategory.create({
        data: { name: `Compras ${s}`, slug: `compras-${s}` },
      })
    ).id;
    ids.product = (
      await prisma.product.create({
        data: {
          categoryId: ids.category,
          unitMeasureId: unit.id,
          manufacturerId: manufacturer.id,
          oemCode: `${s}P`,
          internalSku: `${s}-P`,
          name: `Pastilla ${s}`,
          priceUsd: '20',
        },
      })
    ).id;
    await prisma.stockQuant.create({
      data: {
        productId: ids.product,
        locationId: ids.location,
        qtyOnHand: '2',
      },
    });
    ids.supplier = (
      await prisma.partner.create({
        data: { taxId: s, name: `Proveedor ${s}`, partnerType: 'SUPPLIER' },
      })
    ).id;
    await prisma.repositionRule.create({
      data: {
        productId: ids.product,
        warehouseId: ids.warehouse,
        preferredSupplierId: ids.supplier,
        minQty: '10',
        maxQty: '30',
        rotationIndex: '1.5',
      },
    });
  }, 120_000);

  afterAll(async () => {
    if (prisma) {
      const userIds = (
        await prisma.user.findMany({
          where: { username: { startsWith: `${s}-` } },
          select: { id: true },
        })
      ).map((u) => u.id);
      await prisma.purchaseLine.deleteMany({
        where: { productId: ids.product },
      });
      await prisma.purchase.deleteMany({ where: { supplierId: ids.supplier } });
      await prisma.repositionRule.deleteMany({
        where: { productId: ids.product },
      });
      await prisma.stockQuant.deleteMany({ where: { productId: ids.product } });
      if (ids.product)
        await prisma.product.deleteMany({ where: { id: ids.product } });
      if (ids.category)
        await prisma.productCategory.deleteMany({
          where: { id: ids.category },
        });
      if (ids.location)
        await prisma.stockLocation.deleteMany({ where: { id: ids.location } });
      if (ids.warehouse)
        await prisma.warehouse.deleteMany({ where: { id: ids.warehouse } });
      if (ids.supplier)
        await prisma.partner.deleteMany({ where: { id: ids.supplier } });
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSecurity.deleteMany({
        where: { userId: { in: userIds } },
      });
      await deleteUsersWithPartners(prisma, userIds);
    }
    await app?.close();
  }, 120_000);

  it('suggestions: the part below its reorder point, with stock and rotation; access by role', async () => {
    const w = String(ids.warehouse);
    expect((await errorOf(SUGGESTIONS, { w }, false)).code).toBe(
      'UNAUTHENTICATED',
    );
    expect((await errorOf(SUGGESTIONS, { w }, tokens.vendedor)).code).toBe(
      'FORBIDDEN',
    );
    const { repositionSuggestions } = await ok(
      SUGGESTIONS,
      { w },
      tokens.almacenista,
    );
    expect(repositionSuggestions).toHaveLength(1);
    expect(repositionSuggestions[0]).toMatchObject({
      available: '2',
      pending: '0',
      minQty: '10',
      maxQty: '30',
      rotationIndex: '1.5',
      suggestedQty: '28',
    });
  });

  it('issuing an order: GERENTE only, PENDING_APPROVAL, exact total, stock unchanged, retry-safe', async () => {
    const input = {
      publicId,
      supplierId: String(ids.supplier),
      currencyId: String(ids.usd),
      justification: 'Reposición por debajo del punto de pedido',
      lines: [
        {
          productId: String(ids.product),
          orderedQty: '28',
          unitCostUsd: '7.35',
        },
      ],
    };
    expect((await errorOf(ISSUE, { i: input }, tokens.almacenista)).code).toBe(
      'FORBIDDEN',
    );
    expect(
      await errorOf(ISSUE, {
        i: { ...input, publicId: undefined, supplierId: null },
      }),
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'supplierId', reason: 'REQUIRED' },
    });
    expect(
      await errorOf(ISSUE, { i: { ...input, publicId: undefined, lines: [] } }),
    ).toMatchObject({ details: { field: 'lines', reason: 'REQUIRED' } });

    const before = await quantity();
    const { issuePurchaseOrder } = await ok(ISSUE, { i: input });
    expect(issuePurchaseOrder).toMatchObject({
      publicId,
      status: 'PENDING_APPROVAL',
      totalUsd: '205.8',
    });
    expect(issuePurchaseOrder.orderNumber).toMatch(/^OC-\d{6,}$/);
    expect(await quantity()).toBe(before);
    expect((await ok(ISSUE, { i: input })).issuePurchaseOrder.id).toBe(
      issuePurchaseOrder.id,
    );
    expect(
      await prisma.purchase.count({ where: { supplierId: ids.supplier } }),
    ).toBe(1);

    const detail = await ok(
      `query($p: ID!) { purchaseOrder(publicId: $p) { status purchaseLines { orderedQty receivedQty unitCostUsd subtotalUsd } } }`,
      { p: publicId },
      tokens.almacenista,
    );
    expect(detail.purchaseOrder).toEqual({
      status: 'PENDING_APPROVAL',
      purchaseLines: [
        {
          orderedQty: '28',
          receivedQty: '0',
          unitCostUsd: null, // cost is hidden without pricing.cost.read
          subtotalUsd: '205.8',
        },
      ],
    });
    const listed = await ok(
      `query($s: BigInt) { purchaseOrders(supplierId: $s, status: PENDING_APPROVAL) { publicId } }`,
      { s: String(ids.supplier) },
    );
    expect(listed.purchaseOrders).toEqual([{ publicId }]);
  });

  it('supplier terms: listed among suppliers and changed with audit', async () => {
    const { suppliers } = await ok(
      `{ suppliers(take: 500) { id } }`,
      {},
      tokens.almacenista,
    );
    expect(suppliers).toContainEqual({ id: String(ids.supplier) });
    const MUT = `mutation($i: UpdateSupplierTermsInput!) { updateSupplierTerms(input: $i) { supplierLeadTimeDays supplierConditions } }`;
    const input = {
      i: {
        supplierId: String(ids.supplier),
        leadTimeDays: 12,
        conditions: 'Crédito 30 días',
      },
    };
    expect((await errorOf(MUT, input, tokens.almacenista)).code).toBe(
      'FORBIDDEN',
    );
    expect((await ok(MUT, input)).updateSupplierTerms).toEqual({
      supplierLeadTimeDays: 12,
      supplierConditions: 'Crédito 30 días',
    });
    const partner = await prisma.partner.findUniqueOrThrow({
      where: { id: ids.supplier },
      select: { publicId: true },
    });
    expect(
      await prisma.auditLog.count({
        where: { entityPublicId: partner.publicId, action: 'UPDATE' },
      }),
    ).toBe(1);
  });

  it('approval (SE-06): roles, approve with history, reject needs a reason, no second decision', async () => {
    const APPROVE = `mutation($p: ID!, $r: String) { approvePurchaseOrder(publicId: $p, reason: $r) { status reviewedBy reviewedAt reviewReason } }`;
    const REASON = 'Precio acordado con el proveedor';
    const REJECT = `mutation($p: ID!, $r: String) { rejectPurchaseOrder(publicId: $p, reason: $r) { status reviewReason } }`;
    const pending = await ok(
      `{ pendingPurchaseOrders(take: 500) { publicId } }`,
      {},
      tokens.almacenista,
    );
    expect(pending.pendingPurchaseOrders).toContainEqual({ publicId });

    expect(
      (await errorOf(APPROVE, { p: publicId, r: REASON }, false)).code,
    ).toBe('UNAUTHENTICATED');
    expect(
      (await errorOf(APPROVE, { p: publicId, r: REASON }, tokens.almacenista))
        .code,
    ).toBe('FORBIDDEN');
    // Approving needs a reason (RN-18).
    expect(await errorOf(APPROVE, { p: publicId })).toMatchObject({
      code: 'VAL-001',
      details: { field: 'reason', reason: 'REQUIRED' },
    });
    const { approvePurchaseOrder } = await ok(APPROVE, {
      p: publicId,
      r: REASON,
    });
    expect(approvePurchaseOrder.status).toBe('APPROVED');
    expect(approvePurchaseOrder.reviewedBy).not.toBeNull();
    expect(approvePurchaseOrder.reviewedAt).not.toBeNull();
    expect(approvePurchaseOrder.reviewReason).toBe(REASON);
    expect((await errorOf(REJECT, { p: publicId, r: 'tarde' })).code).toBe(
      'CONFLICT',
    );

    const { purchaseOrder } = await ok(
      `query($p: ID!) { purchaseOrder(publicId: $p) { history { action username reason } } }`,
      { p: publicId },
    );
    expect(purchaseOrder.history).toEqual([
      { action: 'CREATE', username: `${s}-gerente`, reason: null },
      { action: 'APPROVE', username: `${s}-gerente`, reason: REASON },
    ]);

    const second = await ok(ISSUE, {
      i: {
        supplierId: String(ids.supplier),
        currencyId: String(ids.usd),
        lines: [
          {
            productId: String(ids.product),
            orderedQty: '1',
            unitCostUsd: '1.00',
          },
        ],
      },
    });
    const other = second.issuePurchaseOrder.publicId as string;
    expect(await errorOf(REJECT, { p: other })).toMatchObject({
      code: 'VAL-001',
      details: { field: 'reason', reason: 'REQUIRED' },
    });
    expect(
      (await ok(REJECT, { p: other, r: 'Proveedor sin existencia' }))
        .rejectPurchaseOrder,
    ).toEqual({
      status: 'REJECTED',
      reviewReason: 'Proveedor sin existencia',
    });
  });
});
