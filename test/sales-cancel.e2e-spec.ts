import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { TransactionService } from './../src/common/transaction.js';
import { InventoryService } from './../src/inventory/inventory.service.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import {
  deleteUsersWithPartners,
  registerVerifiedUser,
} from './helpers/auth-e2e.helper.js';

// GC-10: annulment of a confirmed sale: stock back, credit note at the original rate, audit. On Dev.
describe('Sale annulment (e2e, GC-10)', { timeout: 180_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `gc10${Date.now().toString(36)}`;
  const tokens = { ana: '', vendedor: '', cajero: '', gerente: '' };
  const ids = {
    maker: 0n,
    product: 0n,
    warehouses: [] as bigint[],
    posShelf: 0n,
    otherShelf: 0n,
    pos: 0n,
    session: 0n,
    customer: 0n,
  };
  const methods = { usd: '', movil: '' };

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

  async function signUp(name: string, roleCode?: string) {
    const username = `${s}-${name}`;
    const signed = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: `Usuario ${name}`,
      password: 'clave-de-prueba-1',
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { username },
      select: { id: true, publicId: true, partnerId: true },
    });
    if (roleCode) {
      const role = await prisma.role.findUniqueOrThrow({
        where: { code: roleCode },
      });
      await prisma.userRole.create({
        data: { userId: user.id, roleId: role.id },
      });
      await app.get(RbacService).invalidateUser(user.publicId);
    }
    return { token: signed.accessToken, user };
  }

  const CREATE = `mutation($i: CreateCounterOrderInput!) { createCounterOrder(input: $i) {
    id publicId orderNumber status channel totalUsd totalVes exchangeRateVes
    saleLines { qty unitPriceUsd unitPriceVes subtotalUsd subtotalVes } } }`;
  const PAY = `mutation($i: RegisterOrderPaymentInput!) { registerOrderPayment(input: $i) {
    publicId status amountOriginal amountUsdEquivalent exchangeRateVes } }`;
  const CONFIRM = `mutation($p: String!) { confirmCounterOrder(publicId: $p) {
    status fulfillmentStatus confirmedAt totalUsd totalVes exchangeRateVes
    saleLines { unitPriceUsd unitPriceVes } } }`;
  const create = (qty: string) => ({
    i: {
      publicId: randomUUID(),
      customerId: ids.customer.toString(),
      posSessionId: ids.session.toString(),
      lines: [{ productId: ids.product.toString(), qty }],
    },
  });
  const pay = (
    orderPublicId: string,
    paymentMethodId: string,
    amountOriginal: string,
    referenceNumber?: string,
  ) => ({
    i: {
      publicId: randomUUID(),
      orderPublicId,
      paymentMethodId,
      amountOriginal,
      referenceNumber,
    },
  });
  const onHand = async (locationId: bigint) =>
    Number(
      (
        await prisma.stockQuant.findFirstOrThrow({
          where: { productId: ids.product, locationId },
        })
      ).qtyOnHand,
    );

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
    for (const code of ['USD', 'VES']) {
      const method = await prisma.paymentMethod.findUniqueOrThrow({
        where: { code: code === 'USD' ? 'CASH_USD' : 'PAGO_MOVIL' },
      });
      methods[code === 'USD' ? 'usd' : 'movil'] = method.id.toString();
    }
    ids.maker = (
      await prisma.manufacturer.create({ data: { name: `${s}-maker` } })
    ).id;
    ids.product = (
      await prisma.product.create({
        data: {
          internalSku: `${s.toUpperCase()}-1`,
          oemCode: 'OEM-GC03',
          name: 'Amortiguador',
          categoryId: category.id,
          unitMeasureId: unit.id,
          manufacturerId: ids.maker,
          priceUsd: '12.50',
          costUsd: '6.00',
        },
      })
    ).id;
    // The POS warehouse has 5 units.
    for (const [i, qty] of ['5', '1'].entries()) {
      const warehouse = await prisma.warehouse.create({
        data: {
          code: `${s.toUpperCase().slice(0, 18)}${i}`,
          name: 'Almacén e2e',
        },
      });
      ids.warehouses.push(warehouse.id);
      const shelf = await prisma.stockLocation.create({
        data: {
          warehouseId: warehouse.id,
          code: `${s}-${i}`,
          name: 'Estante e2e',
          locationType: 'INTERNAL',
        },
      });
      await prisma.stockQuant.create({
        data: { productId: ids.product, locationId: shelf.id, qtyOnHand: qty },
      });
      if (i === 0) ids.posShelf = shelf.id;
      else ids.otherShelf = shelf.id;
    }
    await app
      .get(TransactionService)
      .run((tx) => app.get(InventoryService).refresh(tx, [ids.product]));

    const ana = await signUp('ana');
    tokens.ana = ana.token;
    ids.customer = ana.user.partnerId!;
    tokens.vendedor = (await signUp('vendedor', 'VENDEDOR')).token;
    const cajero = await signUp('cajero', 'CAJERO');
    tokens.cajero = cajero.token;
    tokens.gerente = (await signUp('gerente', 'GERENTE')).token;
    ids.pos = (
      await prisma.pOS.create({
        data: {
          code: s.toUpperCase().slice(0, 30),
          name: 'Caja e2e',
          warehouseId: ids.warehouses[0],
        },
      })
    ).id;
    ids.session = (
      await prisma.pOSSession.create({
        data: { posId: ids.pos, cashierId: cajero.user.id },
      })
    ).id;
  }, 180_000);

  afterAll(async () => {
    if (prisma) {
      const users = await prisma.user.findMany({
        where: { username: { startsWith: `${s}-` } },
        select: { id: true },
      });
      const userIds = users.map((u) => u.id);
      const sales = (
        await prisma.sale.findMany({
          where: { posSessionId: ids.session || -1n },
          select: { id: true },
        })
      ).map((x) => x.id);
      const invoices = (
        await prisma.invoice.findMany({
          where: { saleId: { in: sales } },
          select: { id: true },
        })
      ).map((i) => i.id);
      const payments = (
        await prisma.payment.findMany({
          where: { posSessionId: ids.session || -1n },
          select: { id: true },
        })
      ).map((p) => p.id);
      const pickings = (
        await prisma.stockPicking.findMany({
          where: { saleId: { in: sales } },
          select: { id: true },
        })
      ).map((p) => p.id);
      const moves = (
        await prisma.stockMove.findMany({
          where: { pickingId: { in: pickings } },
          select: { id: true },
        })
      ).map((m) => m.id);
      await prisma.paymentPartial.deleteMany({
        where: { paymentId: { in: payments } },
      });
      await prisma.payment.deleteMany({ where: { id: { in: payments } } });
      const claims = (
        await prisma.warrantyClaim.findMany({
          where: { saleId: { in: sales } },
          select: { id: true },
        })
      ).map((c) => c.id);
      await prisma.invoiceLine.deleteMany({
        where: { invoiceId: { in: invoices } },
      });
      // Credit notes point to their receipt: delete them first.
      await prisma.invoice.deleteMany({
        where: { id: { in: invoices }, parentId: { not: null } },
      });
      await prisma.invoice.deleteMany({ where: { id: { in: invoices } } });
      await prisma.stockMoveLine.deleteMany({
        where: { stockMoveId: { in: moves } },
      });
      // Reversing moves point to the moves they reverse.
      await prisma.stockMove.deleteMany({
        where: { id: { in: moves }, reversesMoveId: { not: null } },
      });
      await prisma.stockMove.deleteMany({ where: { id: { in: moves } } });
      await prisma.stockPicking.deleteMany({ where: { id: { in: pickings } } });
      await prisma.warrantyClaim.deleteMany({ where: { id: { in: claims } } });
      await prisma.saleLine.deleteMany({ where: { saleId: { in: sales } } });
      await prisma.sale.deleteMany({ where: { id: { in: sales } } });
      await prisma.pOSSession.deleteMany({ where: { id: ids.session || -1n } });
      await prisma.pOS.deleteMany({ where: { id: ids.pos || -1n } });
      await prisma.stockQuant.deleteMany({
        where: { productId: ids.product || -1n },
      });
      await prisma.stockLocation.deleteMany({
        where: { warehouseId: { in: ids.warehouses } },
      });
      await prisma.warehouse.deleteMany({
        where: { id: { in: ids.warehouses } },
      });
      await prisma.product.deleteMany({ where: { id: ids.product || -1n } });
      await prisma.manufacturer.deleteMany({ where: { id: ids.maker || -1n } });
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.userSecurity.deleteMany({
        where: { userId: { in: userIds } },
      });
      await deleteUsersWithPartners(prisma, userIds);
    }
    await app?.close();
  }, 180_000);

  const CANCEL = `mutation($i: CancelSaleInput!) { cancelSale(input: $i) {
    sale { publicId status fulfillmentStatus cancelReason cancelledAt cancelledBy totalUsd totalVes exchangeRateVes orderNumber }
    creditNote { publicId type documentNumber parentId rateId rate totalUsd totalVes } } }`;

  async function confirmedSale(qty: string) {
    const order = (await ok(CREATE, create(qty), tokens.vendedor))
      .createCounterOrder;
    await ok(
      PAY,
      pay(order.publicId, methods.usd, order.totalUsd),
      tokens.cajero,
    );
    await ok(CONFIRM, { p: order.publicId }, tokens.cajero);
    return order as {
      id: string;
      publicId: string;
      totalUsd: string;
      exchangeRateVes: string;
    };
  }

  it('a supervisor annuls a confirmed sale once: stock back, NC at the original rate, audited', async () => {
    const order = await confirmedSale('2');
    expect(await onHand(ids.posShelf)).toBe(3);
    const vars = (over: Record<string, unknown> = {}) => ({
      i: {
        salePublicId: order.publicId,
        reason: 'El cliente devolvió la compra el mismo día',
        creditNotePublicId: ncId,
        ...over,
      },
    });
    const ncId = randomUUID();

    // Only a supervisor; the reason is required. Nothing changes meanwhile.
    expect(
      (await gql(CANCEL, vars(), tokens.cajero)).errors![0].extensions.code,
    ).toBe('FORBIDDEN');
    expect(
      (await gql(CANCEL, vars({ reason: '   ' }), tokens.gerente)).errors![0]
        .extensions,
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'reason', reason: 'REQUIRED' },
    });
    expect(await onHand(ids.posShelf)).toBe(3);

    // Two annulments at once: one does it, both see the same result.
    const both = await Promise.all([
      gql(CANCEL, vars(), tokens.gerente),
      gql(CANCEL, vars(), tokens.gerente),
    ]);
    for (const b of both) expect(b.errors).toBeUndefined();
    const { sale, creditNote } = both[0].data!.cancelSale;
    expect(sale).toMatchObject({
      status: 'CANCELLED',
      fulfillmentStatus: 'CANCELLED',
      cancelReason: 'El cliente devolvió la compra el mismo día',
      totalUsd: order.totalUsd,
      exchangeRateVes: order.exchangeRateVes,
    });
    expect(sale.cancelledAt).not.toBeNull();
    expect(both[1].data!.cancelSale.creditNote.publicId).toBe(ncId);

    const receipt = await prisma.invoice.findFirstOrThrow({
      where: { saleId: BigInt(order.id), type: 'FC' },
    });
    expect(creditNote).toMatchObject({
      publicId: ncId,
      type: 'NC',
      parentId: receipt.id.toString(),
      rateId: receipt.rateId.toString(),
      rate: receipt.rate.toString(),
      totalUsd: order.totalUsd,
    });
    expect(
      await prisma.invoice.count({
        where: { saleId: BigInt(order.id), type: 'NC' },
      }),
    ).toBe(1);

    // Stock back once, and the product totals with it.
    expect(await onHand(ids.posShelf)).toBe(5);
    expect(
      await prisma.stockPicking.count({
        where: {
          saleId: BigInt(order.id),
          pickingType: 'INCOMING_CANCELLATION',
        },
      }),
    ).toBe(1);
    const product = await prisma.product.findUniqueOrThrow({
      where: { id: ids.product },
    });
    expect(product.qtyAvailable.toString()).toBe('6');

    const audit = await prisma.auditLog.findMany({
      where: { entityPublicId: { in: [order.publicId, ncId] } },
      select: { action: true, entityName: true, reason: true },
    });
    expect(audit).toEqual(
      expect.arrayContaining([
        {
          action: 'CANCEL',
          entityName: 'Sale',
          reason: 'El cliente devolvió la compra el mismo día',
        },
        expect.objectContaining({ action: 'CREATE', entityName: 'Invoice' }),
      ]),
    );
    expect(audit.filter((a) => a.action === 'CANCEL')).toHaveLength(1);

    // Repeating it later returns the same; a quotation is not annulled here.
    const again = (await ok(CANCEL, vars(), tokens.gerente)).cancelSale;
    expect(again.creditNote.publicId).toBe(ncId);
    const draft = (await ok(CREATE, create('1'), tokens.vendedor))
      .createCounterOrder;
    expect(
      (
        await gql(
          CANCEL,
          {
            i: {
              salePublicId: draft.publicId,
              reason: 'x',
              creditNotePublicId: randomUUID(),
            },
          },
          tokens.gerente,
        )
      ).errors![0].extensions.code,
    ).toBe('CONFLICT');
  });

  it('an open warranty claim blocks the annulment; after a credited claim only the rest comes back and is credited', async () => {
    const order = await confirmedSale('2');
    const shelfBefore = await onHand(ids.posShelf);
    const sale = await prisma.sale.findUniqueOrThrow({
      where: { id: BigInt(order.id) },
      include: { saleLines: true },
    });
    const receipt = await prisma.invoice.findFirstOrThrow({
      where: { saleId: sale.id, type: 'FC' },
      include: { invoiceLines: true },
    });
    const claim = await prisma.warrantyClaim.create({
      data: {
        claimNumber: `GAR-${s}`.slice(0, 50),
        saleId: sale.id,
        saleLineId: sale.saleLines[0].id,
        customerId: ids.customer,
        productId: ids.product,
        claimedQty: '1.000',
        customerDeclaredReason: 'Ruido al frenar',
      },
    });
    const vars = (ncId: string) => ({
      i: {
        salePublicId: order.publicId,
        reason: 'Devolución con reclamo de garantía',
        creditNotePublicId: ncId,
      },
    });

    // The claim is still open: no annulment, nothing moves
    expect(
      (await gql(CANCEL, vars(randomUUID()), tokens.gerente)).errors![0]
        .extensions,
    ).toMatchObject({ code: 'CONFLICT', details: { field: 'salePublicId' } });
    expect(await onHand(ids.posShelf)).toBe(shelfBefore);

    // The claim got a warranty NC for 1 unit (SC-02), the unit stayed with the claim
    const line = receipt.invoiceLines[0];
    const unitTotal = line.totalUsd.div(line.qty).toDecimalPlaces(2);
    await prisma.warrantyClaim.update({
      where: { id: claim.id },
      data: {
        status: 'RESOLVED',
        resolutionType: 'CREDIT_NOTE',
        resolvedAt: new Date(),
      },
    });
    await prisma.invoice.create({
      data: {
        type: 'NC',
        documentNumber: `NCG-${s}`.slice(0, 50),
        parentId: receipt.id,
        saleId: sale.id,
        warrantyClaimId: claim.id,
        partnerId: ids.customer,
        issueDate: new Date(),
        rateId: receipt.rateId,
        rate: receipt.rate,
        totalUsd: unitTotal,
        totalVes: unitTotal.mul(receipt.rate).toDecimalPlaces(2),
      },
    });

    const ncId = randomUUID();
    const { creditNote } = (await ok(CANCEL, vars(ncId), tokens.gerente))
      .cancelSale;
    // Paid in full; what the warranty NC already credited is not credited again
    expect(creditNote.publicId).toBe(ncId);
    expect(Number(creditNote.totalUsd)).toBe(
      receipt.totalUsd.minus(unitTotal).toNumber(),
    );
    // Only the unit not under the claim goes back to the shelf
    expect(await onHand(ids.posShelf)).toBe(shelfBefore + 1);
    expect(
      await prisma.invoice.count({
        where: { saleId: sale.id, type: 'NC', warrantyClaimId: null },
      }),
    ).toBe(1);
  });
});
