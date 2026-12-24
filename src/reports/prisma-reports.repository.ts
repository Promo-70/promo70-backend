import { Injectable } from '@nestjs/common';
import {
  Prisma,
  type PurchaseStatus,
  type SalesChannel,
  type SaleStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CashReportData,
  PurchasesReportData,
  ReportsRepository,
  SaleReceiptLookup,
  SalesReportData,
  StockReportData,
} from './reports.repository.js';
import { groupByCurrency, type ValidPeriod } from './reports.rules.js';

@Injectable()
export class PrismaReportsRepository implements ReportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Purchases received in the period: RECEIVED or PARTIALLY_RECEIVED with an INCOMING_PURCHASE
   * receipt (picking) completed in it. Amounts are the value of the goods actually received in the
   * period, not the whole order: for each done StockMove of those receipts, done_qty x the purchase
   * line's unit value (subtotal_with_tax_usd / ordered_qty), summed per purchase and rounded to
   * cents. A purchase received in several periods therefore counts each receipt once, in the period
   * it was completed, and the part not yet received counts nowhere. Each amount is in the currency
   * the purchase was agreed in: USD for a USD purchase, the USD value at its frozen
   * exchange_rate_value for a VES one.
   */
  async purchasesReport(
    period: ValidPeriod,
    skip: number,
    take: number,
    includeCost: boolean,
  ): Promise<PurchasesReportData> {
    const received = Prisma.sql`
      SELECT pk.purchase_id, MAX(pk.completed_at) AS received_at,
        ROUND(COALESCE(SUM(pl.subtotal_with_tax_usd * sm.done_qty / pl.ordered_qty), 0), 2) AS received_usd
      FROM "StockPicking" pk
      JOIN "StockMove" sm ON sm.picking_id = pk.id
      JOIN "PurchaseLine" pl ON pl.id = sm.purchase_line_id AND pl.purchase_id = pk.purchase_id
      WHERE pk.picking_type = 'INCOMING_PURCHASE'
        AND pk.status = 'COMPLETED'
        AND pk.completed_at >= ${period.from}
        AND pk.completed_at <= ${period.to}
      GROUP BY pk.purchase_id`;
    const amount = Prisma.sql`CASE WHEN c.is_base THEN r.received_usd ELSE ROUND(r.received_usd * p.exchange_rate_value, 2) END`;
    const base = Prisma.sql`
      FROM "Purchase" p
      JOIN (${received}) r ON r.purchase_id = p.id
      JOIN "Currency" c ON c.id = p.currency_id
      JOIN "Partner" s ON s.id = p.supplier_id
      WHERE p.status IN ('RECEIVED', 'PARTIALLY_RECEIVED')`;

    const [aggRows, supplierRows, countRows, rows] = await Promise.all([
      includeCost
        ? this.prisma.$queryRaw<
            Array<{
              currency_code: string;
              total_amount: Prisma.Decimal;
              total_usd: Prisma.Decimal;
            }>
          >`
            SELECT TRIM(c.code) AS currency_code,
              COALESCE(SUM(${amount}), 0) AS total_amount,
              COALESCE(SUM(r.received_usd), 0) AS total_usd
            ${base}
            GROUP BY TRIM(c.code)
            ORDER BY TRIM(c.code) ASC
          `
        : Promise.resolve([]),
      includeCost
        ? this.prisma.$queryRaw<
            Array<{
              supplier_name: string;
              currency_code: string;
              total_amount: Prisma.Decimal;
              n: bigint;
            }>
          >`
            SELECT s.name AS supplier_name, TRIM(c.code) AS currency_code,
              COALESCE(SUM(${amount}), 0) AS total_amount, COUNT(*) AS n
            ${base}
            GROUP BY s.id, s.name, TRIM(c.code)
            ORDER BY s.name ASC, TRIM(c.code) ASC
          `
        : Promise.resolve([]),
      this.prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT COUNT(*) AS n ${base}
      `,
      this.prisma.$queryRaw<
        Array<{
          public_id: string;
          order_number: string;
          status: PurchaseStatus;
          supplier_name: string;
          currency_code: string;
          total_amount: Prisma.Decimal;
          received_usd: Prisma.Decimal;
          order_total_usd: Prisma.Decimal;
          received_at: Date;
          created_at: Date;
        }>
      >`
        SELECT p.public_id::text AS public_id, p.order_number, p.status,
          s.name AS supplier_name, TRIM(c.code) AS currency_code,
          ${amount} AS total_amount, r.received_usd, p.total_usd AS order_total_usd,
          r.received_at, p.created_at
        ${base}
        ORDER BY r.received_at DESC, p.id DESC
        LIMIT ${take} OFFSET ${skip}
      `,
    ]);

    const usdTotal = aggRows.reduce(
      (sum, r) => sum.plus(r.total_usd),
      new Prisma.Decimal(0),
    );
    return {
      totals: groupByCurrency(
        aggRows.map((r) => ({
          currencyCode: r.currency_code,
          amount: r.total_amount,
        })),
      ),
      usdEquivalentTotals: includeCost
        ? groupByCurrency([{ currencyCode: 'USD', amount: usdTotal }])
        : [],
      bySupplier: supplierRows.map((r) => ({
        supplierName: r.supplier_name,
        currencyCode: r.currency_code,
        amount: new Prisma.Decimal(r.total_amount).toFixed(2),
        count: Number(r.n),
      })),
      totalCount: Number(countRows[0]?.n ?? 0),
      details: rows.map((r) => ({
        publicId: r.public_id,
        orderNumber: r.order_number,
        supplierName: r.supplier_name,
        currencyCode: r.currency_code,
        status: r.status,
        amount: includeCost
          ? new Prisma.Decimal(r.total_amount).toFixed(2)
          : null,
        totalUsd: includeCost
          ? new Prisma.Decimal(r.received_usd).toFixed(2)
          : null,
        orderTotalUsd: includeCost
          ? new Prisma.Decimal(r.order_total_usd).toFixed(2)
          : null,
        receivedAt: r.received_at,
        createdAt: r.created_at,
      })),
    };
  }

  /**
   * Stock as of `asOf` (RF-03). Quantities are the current ones (Product.qty_*, kept from StockQuant
   * by InventoryService) minus the net effect of the stock move lines of COMPLETED pickings
   * completed after `asOf`, counted only on the locations that hold stock (INTERNAL, CUSTODY,
   * DAMAGED): available = AVAILABLE units on sellable locations, custody = IN_CUSTODY, damaged =
   * DAMAGED. Reserved units as of a past date are the StockReservation rows active then (created
   * before it and still ACTIVE or released/consumed after it); for a date not in the past, the
   * current reserved quantity. The valuation is available units as of the date at the current
   * Product.cost_usd (weighted average cost): the model keeps no cost history.
   */
  async stockReport(
    asOf: Date,
    skip: number,
    take: number,
    includeCost: boolean,
  ): Promise<StockReportData> {
    const past = asOf.getTime() < Date.now();
    const asOfRows = Prisma.sql`
      WITH real_loc AS (
        SELECT id, is_sellable FROM "StockLocation"
        WHERE location_type IN ('INTERNAL', 'CUSTODY', 'DAMAGED')
      ),
      after_moves AS (
        SELECT sm.product_id,
          COALESCE(SUM(ml.qty) FILTER (WHERE ml.condition = 'AVAILABLE' AND dl.is_sellable), 0)
            - COALESCE(SUM(ml.qty) FILTER (WHERE ml.condition = 'AVAILABLE' AND sl.is_sellable), 0) AS d_available,
          COALESCE(SUM(ml.qty) FILTER (WHERE ml.condition = 'IN_CUSTODY' AND dl.id IS NOT NULL), 0)
            - COALESCE(SUM(ml.qty) FILTER (WHERE ml.condition = 'IN_CUSTODY' AND sl.id IS NOT NULL), 0) AS d_custody,
          COALESCE(SUM(ml.qty) FILTER (WHERE ml.condition = 'DAMAGED' AND dl.id IS NOT NULL), 0)
            - COALESCE(SUM(ml.qty) FILTER (WHERE ml.condition = 'DAMAGED' AND sl.id IS NOT NULL), 0) AS d_damaged
        FROM "StockMoveLine" ml
        JOIN "StockMove" sm ON sm.id = ml.stock_move_id
        JOIN "StockPicking" pk ON pk.id = sm.picking_id
        LEFT JOIN real_loc dl ON dl.id = ml.dest_location_id
        LEFT JOIN real_loc sl ON sl.id = ml.source_location_id
        WHERE pk.status = 'COMPLETED' AND pk.completed_at > ${asOf}
        GROUP BY sm.product_id
      ),
      reserved AS (
        SELECT product_id, SUM(qty) AS qty
        FROM "StockReservation"
        WHERE created_at <= ${asOf} AND (status = 'ACTIVE' OR updated_at > ${asOf})
        GROUP BY product_id
      )
      SELECT p.id, p.public_id::text AS public_id, p.internal_sku, p.name, p.cost_usd,
        p.qty_available - COALESCE(a.d_available, 0) AS qty_available,
        ${past ? Prisma.sql`COALESCE(r.qty, 0)` : Prisma.sql`p.qty_reserved`} AS qty_reserved,
        p.qty_in_custody - COALESCE(a.d_custody, 0) AS qty_in_custody,
        p.qty_damaged - COALESCE(a.d_damaged, 0) AS qty_damaged
      FROM "Product" p
      LEFT JOIN after_moves a ON a.product_id = p.id
      LEFT JOIN reserved r ON r.product_id = p.id
      WHERE p.is_active = true`;

    const [valRows, totalCount, rows] = await Promise.all([
      includeCost
        ? this.prisma.$queryRaw<Array<{ valuation: Prisma.Decimal }>>`
            SELECT COALESCE(SUM(ROUND(s.qty_available * s.cost_usd, 2)), 0) AS valuation
            FROM (${asOfRows}) s
          `
        : Promise.resolve([{ valuation: new Prisma.Decimal(0) }]),
      this.prisma.product.count({ where: { isActive: true } }),
      this.prisma.$queryRaw<
        Array<{
          public_id: string;
          internal_sku: string;
          name: string;
          cost_usd: Prisma.Decimal;
          qty_available: Prisma.Decimal;
          qty_reserved: Prisma.Decimal;
          qty_in_custody: Prisma.Decimal;
          qty_damaged: Prisma.Decimal;
        }>
      >`
        SELECT * FROM (${asOfRows}) s
        ORDER BY s.name ASC, s.id ASC
        LIMIT ${take} OFFSET ${skip}
      `,
    ]);

    const dec = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
    const valuation = dec(valRows[0]?.valuation ?? 0)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      .toFixed(2);

    return {
      valuationUsd: valuation,
      totalCount,
      details: rows.map((p) => ({
        productPublicId: p.public_id,
        internalSku: p.internal_sku,
        name: p.name,
        qtyAvailable: dec(p.qty_available).toFixed(3),
        qtyReserved: dec(p.qty_reserved).toFixed(3),
        qtyInCustody: dec(p.qty_in_custody).toFixed(3),
        qtyDamaged: dec(p.qty_damaged).toFixed(3),
        unitCostUsd: includeCost ? dec(p.cost_usd).toFixed(2) : null,
        valuationUsd: includeCost
          ? dec(p.qty_available)
              .mul(p.cost_usd)
              .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
              .toFixed(2)
          : null,
      })),
    };
  }

  async salesReport(
    period: ValidPeriod,
    skip: number,
    take: number,
  ): Promise<SalesReportData> {
    const [confirmedAgg, cancelledAgg, totalCount, rows, breakdownRows] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{ total_usd: Prisma.Decimal; total_ves: Prisma.Decimal }>
      >`
        SELECT
          COALESCE(SUM(total_usd), 0) AS total_usd,
          COALESCE(SUM(total_ves), 0) AS total_ves
        FROM "Sale"
        WHERE status = 'CONFIRMED'
          AND confirmed_at >= ${period.from}
          AND confirmed_at <= ${period.to}
      `,
      this.prisma.$queryRaw<
        Array<{ total_usd: Prisma.Decimal; total_ves: Prisma.Decimal }>
      >`
        SELECT
          COALESCE(SUM(total_usd), 0) AS total_usd,
          COALESCE(SUM(total_ves), 0) AS total_ves
        FROM "Sale"
        WHERE status = 'CANCELLED'
          AND cancelled_at >= ${period.from}
          AND cancelled_at <= ${period.to}
      `,
      this.prisma.sale.count({
        where: {
          OR: [
            {
              status: 'CONFIRMED',
              confirmedAt: { gte: period.from, lte: period.to },
            },
            {
              status: 'CANCELLED',
              cancelledAt: { gte: period.from, lte: period.to },
            },
          ],
        },
      }),
      this.prisma.sale.findMany({
        where: {
          OR: [
            {
              status: 'CONFIRMED',
              confirmedAt: { gte: period.from, lte: period.to },
            },
            {
              status: 'CANCELLED',
              cancelledAt: { gte: period.from, lte: period.to },
            },
          ],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
        select: {
          publicId: true,
          orderNumber: true,
          channel: true,
          status: true,
          totalUsd: true,
          totalVes: true,
          exchangeRateVes: true,
          confirmedAt: true,
          cancelledAt: true,
          invoices: {
            where: { type: 'NC' },
            select: { id: true },
          },
        },
      }),
      // RF-03: by channel and status (confirmed by confirmation date, cancelled by cancellation date)
      this.prisma.$queryRaw<
        Array<{
          channel: SalesChannel;
          status: SaleStatus;
          total_usd: Prisma.Decimal;
          total_ves: Prisma.Decimal;
          n: bigint;
        }>
      >`
        SELECT channel, status,
          COALESCE(SUM(total_usd), 0) AS total_usd,
          COALESCE(SUM(total_ves), 0) AS total_ves,
          COUNT(*) AS n
        FROM "Sale"
        WHERE (status = 'CONFIRMED' AND confirmed_at >= ${period.from} AND confirmed_at <= ${period.to})
           OR (status = 'CANCELLED' AND cancelled_at >= ${period.from} AND cancelled_at <= ${period.to})
        GROUP BY channel, status
        ORDER BY channel ASC, status ASC
      `,
    ]);

    const conf = confirmedAgg[0];
    const canc = cancelledAgg[0];

    const totals =
      conf && (new Prisma.Decimal(conf.total_usd).gt(0) || new Prisma.Decimal(conf.total_ves).gt(0))
        ? groupByCurrency([
            { currencyCode: 'USD', amount: conf.total_usd },
            { currencyCode: 'VES', amount: conf.total_ves },
          ])
        : [];

    const cancelledTotals =
      canc && (new Prisma.Decimal(canc.total_usd).gt(0) || new Prisma.Decimal(canc.total_ves).gt(0))
        ? groupByCurrency([
            { currencyCode: 'USD', amount: canc.total_usd },
            { currencyCode: 'VES', amount: canc.total_ves },
          ])
        : [];

    const breakdown = breakdownRows.flatMap((r) =>
      groupByCurrency([
        { currencyCode: 'USD', amount: r.total_usd },
        { currencyCode: 'VES', amount: r.total_ves },
      ]).map((t) => ({
        channel: r.channel,
        status: r.status,
        currencyCode: t.currencyCode,
        amount: t.amount,
        count: Number(r.n),
      })),
    );

    return {
      totals,
      cancelledTotals,
      breakdown,
      totalCount,
      details: rows.map((r) => ({
        publicId: r.publicId,
        orderNumber: r.orderNumber,
        channel: r.channel,
        status: r.status,
        totalUsd: r.totalUsd.toFixed(2),
        totalVes: r.totalVes.toFixed(2),
        exchangeRateVes: r.exchangeRateVes.toFixed(6),
        confirmedAt: r.confirmedAt,
        cancelledAt: r.cancelledAt,
        creditNoteCount: r.invoices.length,
      })),
    };
  }

  async cashReport(
    period: ValidPeriod,
    skip: number,
    take: number,
  ): Promise<CashReportData> {
    const [aggRows, totalCount, sessions] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          currency_code: string;
          expected_sum: Prisma.Decimal;
          counted_sum: Prisma.Decimal;
          diff_sum: Prisma.Decimal;
        }>
      >`
        SELECT
          TRIM(c.code) AS currency_code,
          COALESCE(SUM(l.expected_amount), 0) AS expected_sum,
          COALESCE(SUM(l.counted_amount), 0) AS counted_sum,
          COALESCE(SUM(l.difference_amount), 0) AS diff_sum
        FROM "POSSessionLine" l
        JOIN "POSSession" s ON s.id = l.pos_session_id
        JOIN "Currency" c ON c.id = l.currency_id
        WHERE s.status IN ('CLOSED_MATCHED', 'CLOSED_WITH_DIFFERENCE')
          AND s.closed_at >= ${period.from}
          AND s.closed_at <= ${period.to}
        GROUP BY TRIM(c.code)
        ORDER BY TRIM(c.code) ASC
      `,
      this.prisma.pOSSession.count({
        where: {
          status: { in: ['CLOSED_MATCHED', 'CLOSED_WITH_DIFFERENCE'] },
          closedAt: { gte: period.from, lte: period.to },
        },
      }),
      this.prisma.pOSSession.findMany({
        where: {
          status: { in: ['CLOSED_MATCHED', 'CLOSED_WITH_DIFFERENCE'] },
          closedAt: { gte: period.from, lte: period.to },
        },
        orderBy: [{ closedAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
        include: {
          pos: { select: { code: true } },
          posSessionLines: {
            include: {
              paymentMethod: { select: { code: true, name: true } },
              currency: { select: { code: true } },
            },
            orderBy: { id: 'asc' },
          },
        },
      }),
    ]);

    return {
      totals: groupByCurrency(
        aggRows.map((r) => ({
          currencyCode: r.currency_code,
          amount: r.counted_sum,
        })),
      ),
      expectedTotals: groupByCurrency(
        aggRows.map((r) => ({
          currencyCode: r.currency_code,
          amount: r.expected_sum,
        })),
      ),
      differenceTotals: groupByCurrency(
        aggRows.map((r) => ({
          currencyCode: r.currency_code,
          amount: r.diff_sum,
        })),
      ),
      totalCount,
      details: sessions.map((s) => ({
        posSessionPublicId: s.publicId,
        posCode: s.pos.code,
        status: s.status,
        closedAt: s.closedAt,
        differenceAuthorizedBy: s.differenceAuthorizedBy,
        differenceAuthorizationReason: s.differenceAuthorizationReason,
        lines: s.posSessionLines.map((l) => ({
          paymentMethodCode: l.paymentMethod.code,
          paymentMethodName: l.paymentMethod.name,
          currencyCode: l.currency.code.trim(),
          expectedAmount: l.expectedAmount.toFixed(2),
          countedAmount: l.countedAmount.toFixed(2),
          differenceAmount: l.differenceAmount.toFixed(2),
        })),
      })),
    };
  }

  async findReceiptBySalePublicId(
    salePublicId: string,
  ): Promise<SaleReceiptLookup | null> {
    const sale = await this.prisma.sale.findUnique({
      where: { publicId: salePublicId },
      select: {
        customerId: true,
        invoices: {
          where: { type: 'FC' },
          orderBy: { id: 'desc' },
          take: 1,
        },
      },
    });
    if (!sale) return null;
    return {
      saleCustomerId: sale.customerId,
      invoice: sale.invoices[0] ?? null,
    };
  }
}
