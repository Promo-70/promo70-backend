import type { Invoice } from '../generated/prisma/client.js';
import type { ValidPeriod } from './reports.rules.js';
import type {
  CashReportItem,
  CurrencyTotal,
  PurchaseReportItem,
  PurchaseSupplierTotal,
  SaleReportItem,
  SalesBreakdownItem,
  StockReportItem,
} from './reports.types.js';

export const REPORTS_REPOSITORY = Symbol('REPORTS_REPOSITORY');

export interface PurchasesReportData {
  totals: CurrencyTotal[];
  usdEquivalentTotals: CurrencyTotal[];
  bySupplier: PurchaseSupplierTotal[];
  totalCount: number;
  details: PurchaseReportItem[];
}

export interface StockReportData {
  valuationUsd: string;
  totalCount: number;
  details: StockReportItem[];
}

export interface SalesReportData {
  totals: CurrencyTotal[];
  cancelledTotals: CurrencyTotal[];
  breakdown: SalesBreakdownItem[];
  totalCount: number;
  details: SaleReportItem[];
}

export interface CashReportData {
  totals: CurrencyTotal[];
  expectedTotals: CurrencyTotal[];
  differenceTotals: CurrencyTotal[];
  totalCount: number;
  details: CashReportItem[];
}

export interface SaleReceiptLookup {
  saleCustomerId: bigint;
  invoice: Invoice | null;
}

export interface ReportsRepository {
  purchasesReport(
    period: ValidPeriod,
    skip: number,
    take: number,
    includeCost: boolean,
  ): Promise<PurchasesReportData>;
  stockReport(
    asOf: Date,
    skip: number,
    take: number,
    includeCost: boolean,
  ): Promise<StockReportData>;
  salesReport(
    period: ValidPeriod,
    skip: number,
    take: number,
  ): Promise<SalesReportData>;
  cashReport(
    period: ValidPeriod,
    skip: number,
    take: number,
  ): Promise<CashReportData>;
  findReceiptBySalePublicId(
    salePublicId: string,
  ): Promise<SaleReceiptLookup | null>;
}
