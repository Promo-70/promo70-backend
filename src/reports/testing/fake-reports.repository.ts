import type {
  CashReportData,
  PurchasesReportData,
  ReportsRepository,
  SaleReceiptLookup,
  SalesReportData,
  StockReportData,
} from '../reports.repository.js';
import type { ValidPeriod } from '../reports.rules.js';

/** In-memory ReportsRepository for AF-06 unit tests. */
export class FakeReportsRepository implements ReportsRepository {
  purchasesData: PurchasesReportData = {
    totals: [],
    usdEquivalentTotals: [],
    bySupplier: [],
    totalCount: 0,
    details: [],
  };
  stockData: StockReportData = { valuationUsd: '0.00', totalCount: 0, details: [] };
  salesData: SalesReportData = {
    totals: [],
    cancelledTotals: [],
    breakdown: [],
    totalCount: 0,
    details: [],
  };
  cashData: CashReportData = {
    totals: [],
    expectedTotals: [],
    differenceTotals: [],
    totalCount: 0,
    details: [],
  };
  readonly receipts = new Map<string, SaleReceiptLookup>();

  async purchasesReport(
    _period: ValidPeriod,
    skip: number,
    take: number,
    includeCost: boolean,
  ): Promise<PurchasesReportData> {
    return {
      totals: includeCost ? this.purchasesData.totals : [],
      usdEquivalentTotals: includeCost
        ? this.purchasesData.usdEquivalentTotals
        : [],
      bySupplier: includeCost ? this.purchasesData.bySupplier : [],
      totalCount: this.purchasesData.totalCount,
      details: this.purchasesData.details.slice(skip, skip + take).map((d) => ({
        ...d,
        amount: includeCost ? d.amount : null,
        totalUsd: includeCost ? d.totalUsd : null,
        orderTotalUsd: includeCost ? d.orderTotalUsd : null,
      })),
    };
  }

  async stockReport(
    _asOf: Date,
    skip: number,
    take: number,
    includeCost: boolean,
  ): Promise<StockReportData> {
    return {
      valuationUsd: includeCost ? this.stockData.valuationUsd : '0.00',
      totalCount: this.stockData.totalCount,
      details: this.stockData.details.slice(skip, skip + take).map((d) => ({
        ...d,
        unitCostUsd: includeCost ? d.unitCostUsd : null,
        valuationUsd: includeCost ? d.valuationUsd : null,
      })),
    };
  }

  async salesReport(
    _period: ValidPeriod,
    skip: number,
    take: number,
  ): Promise<SalesReportData> {
    return {
      ...this.salesData,
      details: this.salesData.details.slice(skip, skip + take),
    };
  }

  async cashReport(
    _period: ValidPeriod,
    skip: number,
    take: number,
  ): Promise<CashReportData> {
    return {
      ...this.cashData,
      details: this.cashData.details.slice(skip, skip + take),
    };
  }

  async findReceiptBySalePublicId(
    salePublicId: string,
  ): Promise<SaleReceiptLookup | null> {
    return this.receipts.get(salePublicId) ?? null;
  }
}
