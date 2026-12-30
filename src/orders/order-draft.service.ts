import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { PricingService } from '../pricing/pricing.service.js';
import { RateService } from '../pricing/rate.service.js';
import type { QuoteCaller } from '../sales/quotes.service.js';
import {
  lineAmounts,
  quoteLines,
  quoteTotals,
  type QuoteLineInput,
} from '../sales/sales.rules.js';
import { StockService } from '../stock/stock.service.js';
import type { VehicleSearchResult } from '../stock/stock.service.js';
import {
  ORDERS_REPOSITORY,
  type OrdersRepository,
  type PurchasedProduct,
} from './orders.repository.js';

export interface DraftLine {
  productId: bigint;
  internalSku: string;
  name: string;
  qty: string;
  /** Sellable units free now: on sellable shelves (no custody or damaged) minus reserved. */
  availableQty: string;
  /** Whether availableQty covers qty. */
  inStock: boolean;
  unitPriceUsd: string;
  unitPriceVes: string;
  subtotalUsd: string;
  subtotalVes: string;
  /** Tax percentage of the product, added on top (0 = exempt). */
  taxPct: string;
  taxAmountUsd: string;
  taxAmountVes: string;
}

export interface OrderDraft {
  lines: DraftLine[];
  /** Products left out: inactive, missing or without an authorized price. */
  omittedProductIds: bigint[];
  subtotalUsd: string;
  taxTotalUsd: string;
  taxTotalVes: string;
  totalUsd: string;
  totalVes: string;
  rate: { value: string; effectiveDate: Date; registeredAt: Date };
}

/**
 * Support to build an order from the web or the mobile app (GC-06): products bought before, parts
 * for the customer's saved vehicles, and a read-only draft with availability and prices in both
 * currencies at the rate in force. The draft reserves nothing: placeOrder checks stock and prices
 * again, and its publicId keeps retries from creating a second order.
 */
@Injectable()
export class OrderDraftService {
  constructor(
    @Inject(ORDERS_REPOSITORY) private readonly repo: OrdersRepository,
    private readonly pricing: PricingService,
    private readonly rates: RateService,
    private readonly stock: StockService,
  ) {}

  /** What the caller bought before, grouped by product. Repeat it with orderDraft: prices are today's. */
  history(
    caller: QuoteCaller,
    skip?: number | null,
    take?: number | null,
  ): Promise<PurchasedProduct[]> {
    if (caller.partnerId == null) return Promise.resolve([]);
    const p = page(skip, take);
    return this.repo.purchaseHistory(caller.partnerId, p.skip, p.take);
  }

  /** Parts that fit one of the caller's saved vehicles (the vehicle search of src/stock). */
  async vehicleParts(
    caller: QuoteCaller,
    input: {
      clientCarPublicId: string;
      categoryId?: bigint | null;
      determinantValue?: string | null;
      skip?: number | null;
      take?: number | null;
    },
  ): Promise<VehicleSearchResult> {
    const car = await this.repo.clientCar(input.clientCarPublicId);
    if (!car || !car.isActive || car.partnerId !== caller.partnerId)
      throw notFoundError();
    const result = await this.stock.searchByVehicle({
      brandId: car.brandId,
      modelId: car.modelId,
      year: car.yearFrom,
      carId: car.carId,
      categoryId: input.categoryId,
      determinantValue: input.determinantValue,
    });
    if ('items' in result) {
      const p = page(input.skip, input.take);
      return { ...result, items: result.items.slice(p.skip, p.skip + p.take) };
    }
    return result;
  }

  /**
   * Availability and prices of the lines for the caller, with one query for the products and the
   * same rate for the whole summary. Inactive or unpriced products are left out and listed.
   */
  async draft(
    caller: QuoteCaller,
    raw: QuoteLineInput[] | null | undefined,
  ): Promise<OrderDraft> {
    if (caller.partnerId == null)
      throw conflictError('customerId', t('errors.sales.noPartner'));
    const partnerId = caller.partnerId;
    const lines = quoteLines(raw);
    const [products, rate] = await Promise.all([
      this.repo.draftProducts(lines.map((l) => l.productId)),
      this.rates.current(),
    ]);
    if (!rate)
      throw new GraphQLError(t('errors.sales.noRate'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
      });
    const rateValue = new Prisma.Decimal(rate.rateValue.toString());
    const byId = new Map(products.map((p) => [p.id, p]));
    const now = new Date();

    const priced = await Promise.all(
      lines.map(async (line) => {
        const product = byId.get(line.productId);
        if (!product) return null;
        const price = await this.pricing.priceForCustomer(
          partnerId,
          line.productId,
          line.qty,
          now,
        );
        if (!price || price.usd.lte(0)) return null;
        const available = Prisma.Decimal.max(
          new Prisma.Decimal(product.qtyAvailable).minus(product.qtyReserved),
          0,
        );
        return {
          product,
          line,
          available,
          amounts: lineAmounts(
            price.usd,
            line.qty,
            rateValue,
            price.tax?.pct ?? '0',
          ),
        };
      }),
    );
    const kept = priced.filter((p) => p != null);
    const totals = quoteTotals(kept.map((p) => p.amounts));
    return {
      lines: kept.map(({ product, line, available, amounts }) => ({
        productId: product.id,
        internalSku: product.internalSku,
        name: product.name,
        qty: line.qty.toString(),
        availableQty: available.toString(),
        inStock: available.gte(line.qty),
        unitPriceUsd: amounts.unitPriceUsd.toFixed(2),
        unitPriceVes: amounts.unitPriceVes.toFixed(2),
        subtotalUsd: amounts.subtotalUsd.toFixed(2),
        subtotalVes: amounts.subtotalVes.toFixed(2),
        taxPct: amounts.taxPct.toFixed(2),
        taxAmountUsd: amounts.taxAmountUsd.toFixed(2),
        taxAmountVes: amounts.taxAmountVes.toFixed(2),
      })),
      omittedProductIds: lines
        .filter((_l, i) => priced[i] == null)
        .map((l) => l.productId),
      subtotalUsd: totals.subtotalUsd.toFixed(2),
      taxTotalUsd: totals.taxTotalUsd.toFixed(2),
      taxTotalVes: totals.taxTotalVes.toFixed(2),
      totalUsd: totals.totalUsd.toFixed(2),
      totalVes: totals.totalVes.toFixed(2),
      rate: {
        value: rateValue.toString(),
        effectiveDate: rate.effectiveDate,
        registeredAt: rate.createdAt,
      },
    };
  }
}
