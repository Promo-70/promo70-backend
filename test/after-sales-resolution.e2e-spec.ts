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

describe(
  'After-Sales Claim Evaluation & Resolution (SC-02 e2e)',
  { timeout: 120_000 },
  () => {
    let app: INestApplication<App>;
    let prisma: PrismaService;
    const s = Date.now().toString(36);
    const createdUserIds: bigint[] = [];

    let managerToken = '';
    let warehouseToken = '';
    let customerToken = '';
    let customerPartnerId = 0n;
    let custodyLocationId = 0n;
    let damagedLocationId = 0n;
    let saleId = 0n;
    let productId = 0n;
    let saleLinePublicId = '';
    let originalRateId = 0n;
    const originalRateValue = '42.500000';

    const gql = (
      query: string,
      variables: Record<string, unknown> = {},
      bearer?: string,
    ) => {
      let req = request(app.getHttpServer())
        .post('/graphql')
        .send({ query, variables });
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
        await prisma.userRole.create({
          data: { userId: user.id, roleId: role.id },
        });
        await app.get(RbacService).invalidateUser(user.publicId);
      }
      return {
        token: signed.accessToken,
        id: user.id,
        partnerId: user.partnerId!,
      };
    }

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PasswordHasher)
        .useValue(new PasswordHasher({ logN: 10 }))
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
      prisma = app.get(PrismaService);

      const mgr = await createUser(`as2-ger-${s}`, 'GERENTE');
      const wh = await createUser(`as2-alm-${s}`, 'ALMACENISTA');
      const cli = await createUser(`as2-cli-${s}`);
      managerToken = mgr.token;
      warehouseToken = wh.token;
      customerToken = cli.token;
      customerPartnerId = cli.partnerId;

      const usd = await prisma.currency.findFirstOrThrow({
        where: { code: 'USD' },
      });
      const ves = await prisma.currency.findFirstOrThrow({
        where: { code: 'VES' },
      });

      // Historical rate for original sale (RN-13) + a newer different rate today
      const histDate = new Date('2025-01-15T00:00:00Z');
      let oldRate = await prisma.rate.findFirst({
        where: {
          fromCurrencyId: usd.id,
          toCurrencyId: ves.id,
          effectiveDate: histDate,
        },
      });
      if (!oldRate) {
        oldRate = await prisma.rate.create({
          data: {
            fromCurrencyId: usd.id,
            toCurrencyId: ves.id,
            rateValue: originalRateValue,
            effectiveDate: histDate,
            registeredBy: mgr.id,
          },
        });
      }
      originalRateId = oldRate.id;

      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const existingToday = await prisma.rate.findFirst({
        where: {
          fromCurrencyId: usd.id,
          toCurrencyId: ves.id,
          effectiveDate: today,
        },
      });
      if (!existingToday) {
        await prisma.rate.create({
          data: {
            fromCurrencyId: usd.id,
            toCurrencyId: ves.id,
            rateValue: '99.990000',
            effectiveDate: today,
            registeredBy: mgr.id,
          },
        });
      }

      const warehouse = await prisma.warehouse.upsert({
        where: { code: `WH-AS2-${s}` },
        update: {},
        create: { code: `WH-AS2-${s}`, name: `Almacén SC-02 ${s}` },
      });
      const custodyLoc = await prisma.stockLocation.create({
        data: {
          warehouseId: warehouse.id,
          code: `CUST-AS2-${s}`,
          name: 'Custodia Garantía Test',
          locationType: 'CUSTODY',
          isSellable: false,
        },
      });
      custodyLocationId = custodyLoc.id;
      const damagedLoc = await prisma.stockLocation.create({
        data: {
          warehouseId: warehouse.id,
          code: `DAN-AS2-${s}`,
          name: 'Dañados Test',
          locationType: 'DAMAGED',
          isSellable: false,
        },
      });
      damagedLocationId = damagedLoc.id;

      const baseProduct = await prisma.product.findFirstOrThrow({
        where: { isActive: true },
        select: {
          categoryId: true,
          unitMeasureId: true,
          manufacturerId: true,
        },
      });
      const sellableLoc = await prisma.stockLocation.create({
        data: {
          warehouseId: warehouse.id,
          code: `SELL-AS2-${s}`,
          name: 'Estante Vendible Test',
          locationType: 'INTERNAL',
          isSellable: true,
        },
      });
      const product = await prisma.product.create({
        data: {
          categoryId: baseProduct.categoryId,
          unitMeasureId: baseProduct.unitMeasureId,
          manufacturerId: baseProduct.manufacturerId,
          oemCode: `OEM-AS2-${s}`,
          internalSku: `SKU-AS2-${s}`,
          name: `Producto SC-02 ${s}`,
          priceUsd: '50.00',
          costUsd: '25.00',
          qtyAvailable: '5.000',
          qtyInCustody: '0.000',
        },
      });
      await prisma.stockQuant.create({
        data: {
          productId: product.id,
          locationId: sellableLoc.id,
          condition: 'AVAILABLE',
          qtyOnHand: '5.000',
          qtyReserved: '0.000',
        },
      });
      productId = product.id;

      // A credit sale of 3 units, nothing paid yet: the customer owes 150.00 (F7: a warranty NC
      // lowers what is still owed on a credit sale)
      await prisma.partner.update({
        where: { id: cli.partnerId },
        data: { currentBalanceUsd: '150.00' },
      });

      const now = new Date();
      const sale = await prisma.sale.create({
        data: {
          orderNumber: `AS2-${s}`,
          customerId: cli.partnerId,
          sellerId: mgr.id,
          channel: 'COUNTER',
          status: 'CONFIRMED',
          isCreditSale: true,
          currencyId: usd.id,
          rateId: oldRate.id,
          exchangeRateVes: originalRateValue,
          subtotalUsd: '150.00',
          totalUsd: '150.00',
          totalVes: '6375.00',
          balanceDueUsd: '150.00',
          fulfillmentStatus: 'DELIVERED',
          confirmedAt: now,
          deliveredAt: now,
          saleLines: {
            create: [
              {
                productId: product.id,
                qty: '3.000',
                unitPriceUsd: '50.00',
                unitPriceVes: '2125.00',
                subtotalUsd: '150.00',
                subtotalVes: '6375.00',
              },
            ],
          },
          invoices: {
            create: [
              {
                type: 'FC',
                documentNumber: `FC-AS2-${s}`,
                partnerId: cli.partnerId,
                issueDate: now,
                rateId: oldRate.id,
                rate: originalRateValue,
                totalUsd: '150.00',
                totalVes: '6375.00',
                invoiceLines: {
                  create: [
                    {
                      productId: product.id,
                      qty: '3.000',
                      unitPriceUsd: '50.00',
                      subtotalUsd: '150.00',
                      taxAmountUsd: '0.00',
                      totalUsd: '150.00',
                    },
                  ],
                },
              },
            ],
          },
        },
        include: { saleLines: true },
      });
      saleId = sale.id;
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

    const OPEN_MUT = `mutation($input: OpenWarrantyClaimInput!) {
      openWarrantyClaim(input: $input) { id publicId status customerDeclaredReason }
    }`;
    const RECEIVE_MUT = `mutation($input: ReceiveWarrantyItemInput!) {
      receiveWarrantyItem(input: $input) { id publicId status statusLabel }
    }`;
    const EVALUATE_MUT = `mutation($input: EvaluateWarrantyClaimInput!) {
      evaluateWarrantyClaim(input: $input) {
        id status customerDeclaredReason verifiedTechnicalCause evaluatedBy
      }
    }`;
    const RESOLVE_MUT = `mutation($input: ResolveWarrantyClaimInput!) {
      resolveWarrantyClaim(input: $input) {
        id publicId status resolutionType resolutionNotes resolvedAt
      }
    }`;
    const stockOf = () =>
      prisma.product.findUniqueOrThrow({
        where: { id: productId },
        select: { qtyAvailable: true, qtyInCustody: true, qtyDamaged: true },
      });
    const open = async (qty: string, reason: string) => {
      const publicId = randomUUID();
      const res = await gql(
        OPEN_MUT,
        { input: { publicId, saleLinePublicId, claimedQty: qty, reason } },
        customerToken,
      ).expect(200);
      expect(res.body.errors).toBeUndefined();
      return publicId;
    };
    const receive = async (claimPublicId: string, qty?: string) => {
      const res = await gql(
        RECEIVE_MUT,
        {
          input: {
            claimPublicId,
            pickingPublicId: randomUUID(),
            destLocationId: custodyLocationId.toString(),
            qty,
          },
        },
        warehouseToken,
      ).expect(200);
      expect(res.body.errors).toBeUndefined();
      return res.body.data.receiveWarrantyItem as { status: string };
    };
    const evaluate = async (claimPublicId: string, cause: string) => {
      const res = await gql(
        EVALUATE_MUT,
        { input: { claimPublicId, verifiedTechnicalCause: cause } },
        managerToken,
      ).expect(200);
      expect(res.body.errors).toBeUndefined();
      return res.body.data.evaluateWarrantyClaim;
    };

    it('receives into custody, evaluates, approves and resolves with an NC at the original rate; the part goes to DAMAGED', async () => {
      const before = await stockOf();

      // 1. Customer opens claim for 1 unit
      const claimPublicId = await open('1', 'Fuga de aceite al instalar');

      // Invalid transition: cannot be credited from UNDER_REVIEW
      const badResolve = await gql(
        RESOLVE_MUT,
        {
          input: {
            claimPublicId,
            resolutionType: 'CREDIT_NOTE',
            resolutionNotes: 'No recibida aún',
            creditNotePublicId: randomUUID(),
          },
        },
        managerToken,
      );
      expect(badResolve.body.errors?.[0]?.extensions?.code).toBe('CONFLICT');

      // 2. Warehouse staff receives item into CUSTODY
      const recv = await gql(
        RECEIVE_MUT,
        {
          input: {
            claimPublicId,
            pickingPublicId: randomUUID(),
            destLocationId: custodyLocationId.toString(),
          },
        },
        warehouseToken,
      ).expect(200);
      expect(recv.body.errors).toBeUndefined();
      expect(recv.body.data.receiveWarrantyItem.status).toBe('IN_CUSTODY');

      const afterReceive = await stockOf();
      expect(afterReceive.qtyAvailable.toString()).toBe(
        before.qtyAvailable.toString(),
      );
      expect(
        afterReceive.qtyInCustody.minus(before.qtyInCustody).toFixed(3),
      ).toBe('1.000');

      // RBAC: ALMACENISTA cannot evaluate
      const whEval = await gql(
        EVALUATE_MUT,
        {
          input: {
            claimPublicId,
            verifiedTechnicalCause: 'Intento sin permiso',
          },
        },
        warehouseToken,
      );
      expect(whEval.body.errors?.[0]?.extensions?.code).toBe('FORBIDDEN');

      // No decision without the verified technical cause
      const unevaluated = await gql(
        RESOLVE_MUT,
        {
          input: {
            claimPublicId,
            resolutionType: 'CREDIT_NOTE',
            resolutionNotes: 'Sin evaluar',
            creditNotePublicId: randomUUID(),
          },
        },
        managerToken,
      );
      expect(unevaluated.body.errors?.[0]?.extensions).toMatchObject({
        code: 'CONFLICT',
        details: { field: 'verifiedTechnicalCause' },
      });

      // 3. Manager evaluates without modifying customerDeclaredReason (RN-12)
      const evaluated = await evaluate(
        claimPublicId,
        'Sello defectuoso de fábrica',
      );
      expect(evaluated.customerDeclaredReason).toBe(
        'Fuga de aceite al instalar',
      );
      expect(evaluated.verifiedTechnicalCause).toBe(
        'Sello defectuoso de fábrica',
      );

      // 4. Manager resolves with CREDIT_NOTE (concurrent duplicate with same creditNotePublicId -> 1 NC)
      const ncPublicId = randomUUID();
      const vars = {
        input: {
          claimPublicId,
          resolutionType: 'CREDIT_NOTE',
          resolutionNotes: 'Garantía aprobada; nota de crédito por 1 unidad',
          creditNotePublicId: ncPublicId,
        },
      };
      const [resA, resB] = await Promise.all([
        gql(RESOLVE_MUT, vars, managerToken),
        gql(RESOLVE_MUT, vars, managerToken),
      ]);
      expect(resA.body.errors, JSON.stringify(resA.body.errors)).toBeUndefined();
      expect(resB.body.errors, JSON.stringify(resB.body.errors)).toBeUndefined();
      expect(resA.body.data.resolveWarrantyClaim.status).toBe('RESOLVED');
      expect(resA.body.data.resolveWarrantyClaim.resolvedAt).not.toBeNull();

      // NC preserves original rate & rateId (RN-13)
      const ncs = await prisma.invoice.findMany({
        where: { publicId: ncPublicId },
        include: { invoiceLines: true },
      });
      expect(ncs).toHaveLength(1);
      expect(ncs[0].type).toBe('NC');
      expect(ncs[0].parentId).not.toBeNull();
      expect(ncs[0].rateId).toBe(originalRateId);
      expect(ncs[0].rate.toFixed(6)).toBe(originalRateValue);
      expect(ncs[0].totalUsd.toFixed(2)).toBe('50.00');
      expect(ncs[0].totalVes.toFixed(2)).toBe('2125.00');
      expect(ncs[0].invoiceLines[0].unitPriceUsd.toFixed(2)).toBe('50.00');

      // Credit sale: the sale's balance due and the customer's balance go down together (F7)
      const partner = await prisma.partner.findUniqueOrThrow({
        where: { id: customerPartnerId },
        select: { currentBalanceUsd: true },
      });
      expect(partner.currentBalanceUsd.toFixed(2)).toBe('100.00');
      const sale = await prisma.sale.findUniqueOrThrow({
        where: { id: saleId },
        select: { balanceDueUsd: true },
      });
      expect(sale.balanceDueUsd.toFixed(2)).toBe('100.00');

      // RF-06: the credited part left custody for DAMAGED, never AVAILABLE
      const afterResolve = await stockOf();
      expect(afterResolve.qtyInCustody.toFixed(3)).toBe(
        before.qtyInCustody.toFixed(3),
      );
      expect(afterResolve.qtyDamaged.minus(before.qtyDamaged).toFixed(3)).toBe(
        '1.000',
      );
      expect(afterResolve.qtyAvailable.toString()).toBe(
        before.qtyAvailable.toString(),
      );
      const damagedQuant = await prisma.stockQuant.findFirstOrThrow({
        where: { productId, locationId: damagedLocationId, condition: 'DAMAGED' },
      });
      expect(damagedQuant.qtyOnHand.toFixed(3)).toBe('1.000');

      // APPROVED persisted and audited before RESOLVED (RT-03 / RT-09)
      const claimAudit = await prisma.auditLog.findMany({
        where: { entityName: 'WarrantyClaim', entityPublicId: claimPublicId },
        orderBy: { id: 'asc' },
        select: { action: true, newValues: true },
      });
      expect(
        claimAudit
          .map((a) => [a.action, (a.newValues as { status?: string })?.status])
          .filter(([, status]) => status),
      ).toEqual([
        ['CREATE', 'UNDER_REVIEW'],
        ['UPDATE', 'IN_CUSTODY'],
        ['APPROVE', 'APPROVED'],
        ['UPDATE', 'RESOLVED'],
      ]);
    });

    it('a rejected claim hands the part back to the customer, the customer reads the reason but not who evaluated', async () => {
      const before = await stockOf();
      const claimPublicId = await open('1', 'Segunda unidad golpeada');
      expect((await receive(claimPublicId)).status).toBe('IN_CUSTODY');
      await evaluate(claimPublicId, 'Golpe externo');

      const rejectVars = {
        input: {
          claimPublicId,
          resolutionType: 'REJECTED',
          resolutionNotes: 'Golpe externo por mala manipulación',
        },
      };
      const rejRes = await gql(RESOLVE_MUT, rejectVars, managerToken).expect(
        200,
      );
      expect(rejRes.body.errors).toBeUndefined();
      expect(rejRes.body.data.resolveWarrantyClaim.status).toBe('REJECTED');
      // Same decision repeated: the same claim, no error
      const again = await gql(RESOLVE_MUT, rejectVars, managerToken);
      expect(again.body.errors).toBeUndefined();
      expect(again.body.data.resolveWarrantyClaim.status).toBe('REJECTED');

      // RF-05: back to the customer, nothing stays in custody, nothing becomes damaged
      const after = await stockOf();
      expect(after.qtyInCustody.toFixed(3)).toBe(
        before.qtyInCustody.toFixed(3),
      );
      expect(after.qtyDamaged.toFixed(3)).toBe(before.qtyDamaged.toFixed(3));
      const claim = await prisma.warrantyClaim.findUniqueOrThrow({
        where: { publicId: claimPublicId },
        select: { id: true },
      });
      expect(
        await prisma.stockPicking.count({
          where: { warrantyClaimId: claim.id, pickingType: 'OUTGOING_WARRANTY' },
        }),
      ).toBe(1);

      const mine = await gql(
        `{ myWarrantyClaims { publicId status resolutionNotes evaluatedByUser { username } } }`,
        {},
        customerToken,
      ).expect(200);
      const rejectedItem = mine.body.data.myWarrantyClaims.find(
        (c: { publicId: string }) => c.publicId === claimPublicId,
      );
      expect(rejectedItem).toMatchObject({
        status: 'REJECTED',
        resolutionNotes: 'Golpe externo por mala manipulación',
        evaluatedByUser: null,
      });
      const staff = await gql(
        `query($id: String!) { warrantyClaim(publicId: $id) { evaluatedByUser { username } } }`,
        { id: claimPublicId },
        managerToken,
      ).expect(200);
      expect(staff.body.data.warrantyClaim.evaluatedByUser.username).toBe(
        `as2-ger-${s}`,
      );
    });

    it('a claim whose part never fully arrived is rejected from UNDER_REVIEW and what arrived goes back to the customer', async () => {
      const before = await stockOf();
      const claimPublicId = await open('2', 'Cliente entrega solo una pieza');
      expect((await receive(claimPublicId, '1')).status).toBe('UNDER_REVIEW');

      const res = await gql(
        RESOLVE_MUT,
        {
          input: {
            claimPublicId,
            resolutionType: 'REJECTED',
            resolutionNotes: 'El cliente no entregó la segunda pieza',
          },
        },
        managerToken,
      ).expect(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data.resolveWarrantyClaim).toMatchObject({
        status: 'REJECTED',
        resolutionType: 'REJECTED',
      });

      const after = await stockOf();
      expect(after.qtyInCustody.toFixed(3)).toBe(
        before.qtyInCustody.toFixed(3),
      );
      expect(after.qtyAvailable.toFixed(3)).toBe(
        before.qtyAvailable.toFixed(3),
      );
      const claim = await prisma.warrantyClaim.findUniqueOrThrow({
        where: { publicId: claimPublicId },
        select: { id: true },
      });
      const back = await prisma.stockPicking.findFirstOrThrow({
        where: { warrantyClaimId: claim.id, pickingType: 'OUTGOING_WARRANTY' },
        include: { stockMoves: true },
      });
      expect(back.stockMoves[0].doneQty.toFixed(3)).toBe('1.000');
      const audit = await prisma.auditLog.findFirstOrThrow({
        where: {
          entityName: 'WarrantyClaim',
          action: 'REJECT',
          entityPublicId: claimPublicId,
        },
      });
      expect(audit.newValues).toMatchObject({ withoutCustody: true });
    });

    it('receives partially, and a REPLACEMENT hands a new unit out of available stock', async () => {
      const before = await stockOf();
      // 3 bought, 1 credited, 1 rejected (does not count): 2 left
      const claimPublicId = await open('2', 'Dos piezas con ruido');
      expect((await receive(claimPublicId, '1')).status).toBe('UNDER_REVIEW');
      expect((await receive(claimPublicId)).status).toBe('IN_CUSTODY');
      await evaluate(claimPublicId, 'Rodamiento defectuoso');

      const res = await gql(
        RESOLVE_MUT,
        {
          input: {
            claimPublicId,
            resolutionType: 'REPLACEMENT',
            resolutionNotes: 'Se entregan dos piezas nuevas',
          },
        },
        managerToken,
      ).expect(200);
      expect(res.body.errors).toBeUndefined();
      expect(res.body.data.resolveWarrantyClaim).toMatchObject({
        status: 'RESOLVED',
        resolutionType: 'REPLACEMENT',
      });

      const after = await stockOf();
      expect(before.qtyAvailable.minus(after.qtyAvailable).toFixed(3)).toBe(
        '2.000',
      );
      expect(after.qtyDamaged.minus(before.qtyDamaged).toFixed(3)).toBe(
        '2.000',
      );
      expect(after.qtyInCustody.toFixed(3)).toBe(
        before.qtyInCustody.toFixed(3),
      );
      const claim = await prisma.warrantyClaim.findUniqueOrThrow({
        where: { publicId: claimPublicId },
        select: { id: true },
      });
      const out = await prisma.stockPicking.findFirstOrThrow({
        where: { warrantyClaimId: claim.id, pickingType: 'OUTGOING_WARRANTY' },
        include: { stockMoves: true },
      });
      expect(out.stockMoves[0].doneQty.toFixed(3)).toBe('2.000');
      expect(out.stockMoves[0].unitCostUsd.toFixed(2)).toBe('25.00');
      // No NC for a replacement
      expect(
        await prisma.invoice.count({ where: { warrantyClaimId: claim.id } }),
      ).toBe(0);
    });
  },
);
