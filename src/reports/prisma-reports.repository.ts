import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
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

  async purchasesReport(
    period: ValidPeriod,
    skip: number,
    take: number,
    includeCost: boolean,
  ): Promise<PurchasesReportData> {
    const [aggRows, totalCount, rows] = await Promise.all([
      includeCost
        ? this.prisma.$queryRaw<
            Array<{ currency_code: string; total_amount: Prisma.Decimal }>
          >`
            SELECT TRIM(c.code) AS currency_code, COALESCE(SUM(p.total_usd), 0) AS total_amount
            FROM "Purchase" p
            JOIN "Currency" c ON c.id = p.currency_id
            WHERE p.status IN ('RECEIVED', 'PARTIALLY_RECEIVED')
              AND p.created_at >= ${period.from}
              AND p.created_at <= ${period.to}
            GROUP BY TRIM(c.code)
            ORDER BY TRIM(c.code) ASC
          `
        : Promise.resolve([]),
      this.prisma.purchase.count({
        where: {
          status: { in: ['RECEIVED', 'PARTIALLY_RECEIVED'] },
          createdAt: { gte: period.from, lte: period.to },
        },
      }),
      this.prisma.purchase.findMany({
        where: {
          status: { in: ['RECEIVED', 'PARTIALLY_RECEIVED'] },
          createdAt: { gte: period.from, lte: period.to },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
        select: {
          publicId: true,
          orderNumber: true,
          status: true,
          totalUsd: true,
          createdAt: true,
          supplier: { select: { name: true } },
          currency: { select: { code: true } },
        },
      }),
    ]);

    return {
      totals: groupByCurrency(
        aggRows.map((r) => ({
          currencyCode: r.currency_code,
          amount: r.total_amount,
        })),
      ),
      totalCount,
      details: rows.map((r) => ({
        publicId: r.publicId,
        orderNumber: r.orderNumber,
        supplierName: r.supplier.name,
        currencyCode: r.currency.code.trim(),
        status: r.status,
        totalUsd: includeCost ? r.totalUsd.toFixed(2) : null,
        createdAt: r.createdAt,
      })),
    };
  }

  async stockReport(
    _asOf: Date,
    skip: number,
    take: number,
    includeCost: boolean,
  ): Promise<StockReportData> {
    const [valRows, totalCount, rows] = await Promise.all([
      includeCost
        ? this.prisma.$queryRaw<Array<{ valuation: Prisma.Decimal }>>`
            SELECT COALESCE(SUM(qty_available * cost_usd), 0) AS valuation
            FROM "Product"
            WHERE is_active = true
          `
        : Promise.resolve([{ valuation: new Prisma.Decimal(0) }]),
      this.prisma.product.count({ where: { isActive: true } }),
      this.prisma.product.findMany({
        where: { isActive: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip,
        take,
        select: {
          publicId: true,
          internalSku: true,
          name: true,
          qtyAvailable: true,
          qtyReserved: true,
          qtyInCustody: true,
          qtyDamaged: true,
          costUsd: true,
        },
      }),
    ]);

    const valuation = new Prisma.Decimal(valRows[0]?.valuation ?? 0)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      .toFixed(2);

    return {
      valuationUsd: valuation,
      totalCount,
      details: rows.map((p) => ({
        productPublicId: p.publicId,
        internalSku: p.internalSku,
        name: p.name,
        qtyAvailable: p.qtyAvailable.toFixed(3),
        qtyReserved: p.qtyReserved.toFixed(3),
        qtyInCustody: p.qtyInCustody.toFixed(3),
        qtyDamaged: p.qtyDamaged.toFixed(3),
        unitCostUsd: includeCost ? p.costUsd.toFixed(2) : null,
        valuationUsd: includeCost
          ? p.qtyAvailable
              .mul(p.costUsd)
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
    const [confirmedAgg, cancelledAgg, totalCount, rows] = await Promise.all([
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

    return {
      totals,
      cancelledTotals,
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
