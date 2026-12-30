import type { Tx } from '../common/transaction.js';
import type { Sale } from '../generated/prisma/client.js';
import type { SalesChannel } from '../graphql/generated/enums.js';

export const QUOTES_REPOSITORY = Symbol('QUOTES_REPOSITORY');

export interface QuoteLineRow {
  productId: bigint;
  qty: string;
}

export type QuoteWithLines = Sale & { lines: QuoteLineRow[] };

export interface NewQuote {
  publicId: string;
  orderNumber: string;
  customerId: bigint;
  sellerId: bigint | null;
  channel: SalesChannel;
  currencyId: bigint;
  rateId: bigint;
  priceListId: bigint | null;
  exchangeRateVes: string;
  subtotalUsd: string;
  taxTotalUsd: string;
  taxTotalVes: string;
  totalUsd: string;
  totalVes: string;
  validUntil: Date;
  lines: Array<{
    productId: bigint;
    priceListRuleId: bigint | null;
    qty: string;
    unitPriceUsd: string;
    unitPriceVes: string;
    subtotalUsd: string;
    subtotalVes: string;
    /** v2.8: the product's tax when quoted; null = exempt */
    taxId: bigint | null;
    taxPct: string;
    taxAmountUsd: string;
    taxAmountVes: string;
  }>;
}

export interface QuoteCustomer {
  id: bigint;
  partnerType: string;
  isActive: boolean;
}

export interface QuoteFilter {
  customerId?: bigint | null;
}

export interface QuotesRepository {
  findByPublicId(publicId: string, tx?: Tx): Promise<QuoteWithLines | null>;
  /** Quotations (status QUOTATION), newest first. */
  list(filter: QuoteFilter, skip: number, take: number): Promise<Sale[]>;
  count(filter: QuoteFilter): Promise<number>;
  customer(id: bigint): Promise<QuoteCustomer | null>;
  baseCurrencyId(): Promise<bigint | null>;
  nextSaleSequence(tx: Tx): Promise<bigint>;
  create(tx: Tx, data: NewQuote): Promise<QuoteWithLines>;
  lock(tx: Tx, id: bigint): Promise<void>;
  /** QUOTATION to CONFIRMED only while valid_until is after `now`; false when another request won. */
  confirm(tx: Tx, id: bigint, now: Date): Promise<boolean>;
}
