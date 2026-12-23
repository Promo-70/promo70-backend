import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { notFoundError, page } from '../common/errors.js';
import { validationError } from '../common/validation-error.js';
import type { Invoice } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  REPORTS_REPOSITORY,
  type ReportsRepository,
} from './reports.repository.js';
import { assertSaleUuid, validatePeriod } from './reports.rules.js';
import type {
  CashReport,
  PeriodInput,
  PurchasesReport,
  SalesReport,
  StockReport,
} from './reports.types.js';

/**
 * Administrative period reports (purchases, stock, sales, cash) with strict currency separation
 * and customer FC receipt lookup (AF-06).
 */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(REPORTS_REPOSITORY) private readonly repo: ReportsRepository,
  ) {}

  async purchasesReport(
    period: PeriodInput,
    includeCost: boolean,
    skip?: number | null,
    take?: number | null,
  ): Promise<PurchasesReport> {
    const valid = validatePeriod(period);
    const p = page(skip, take);
    return this.repo.purchasesReport(valid, p.skip, p.take, includeCost);
  }

  async stockReport(
    asOf: Date,
    includeCost: boolean,
    skip?: number | null,
    take?: number | null,
  ): Promise<StockReport> {
    const date = asOf instanceof Date ? asOf : new Date(asOf);
    if (Number.isNaN(date.getTime())) {
      throw validationError('asOf', 'INVALID');
    }
    const p = page(skip, take);
    const data = await this.repo.stockReport(date, p.skip, p.take, includeCost);
    return {
      asOf: date,
      totals: includeCost
        ? [{ currencyCode: 'USD', amount: data.valuationUsd }]
        : [],
      totalCount: data.totalCount,
      details: data.details,
    };
  }

  async salesReport(
    period: PeriodInput,
    skip?: number | null,
    take?: number | null,
  ): Promise<SalesReport> {
    const valid = validatePeriod(period);
    const p = page(skip, take);
    return this.repo.salesReport(valid, p.skip, p.take);
  }

  async cashReport(
    period: PeriodInput,
    skip?: number | null,
    take?: number | null,
  ): Promise<CashReport> {
    const valid = validatePeriod(period);
    const p = page(skip, take);
    return this.repo.cashReport(valid, p.skip, p.take);
  }

  /**
   * Returns the customer's own FC receipt (`Invoice`) for a sale (RF-06).
   * Attempting to read another customer's sale returns FORBIDDEN.
   */
  async myReceipt(
    salePublicId: string,
    partnerId: bigint | null,
  ): Promise<Invoice> {
    const cleanId = assertSaleUuid(salePublicId);
    const lookup = await this.repo.findReceiptBySalePublicId(cleanId);
    if (!lookup) throw notFoundError();
    if (partnerId === null || lookup.saleCustomerId !== partnerId) {
      throw new GraphQLError(t('errors.auth.forbidden'), {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    if (!lookup.invoice) throw notFoundError();
    return lookup.invoice;
  }
}
