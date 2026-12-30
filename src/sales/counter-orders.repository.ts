import type { Tx } from '../common/transaction.js';
import type {
  Invoice,
  POSSessionStatus,
  Payment,
  Sale,
  SaleStatus,
} from '../generated/prisma/client.js';
import type { NewQuote } from './quotes.repository.js';

export const COUNTER_ORDERS_REPOSITORY = Symbol('COUNTER_ORDERS_REPOSITORY');

export interface CounterLineRow {
  id: bigint;
  productId: bigint;
  qty: string;
  unitPriceUsd: string;
  subtotalUsd: string;
  /** v2.8: tax frozen on the line; null = exempt */
  taxId: bigint | null;
  taxAmountUsd: string;
}

export type CounterOrder = Sale & { lines: CounterLineRow[] };

/** A counter order draft: the priced data, QUOTATION with its POS session and no validity. */
export type NewCounterOrder = Omit<NewQuote, 'validUntil' | 'channel'> & {
  posSessionId: bigint;
};

export interface PosSessionRow {
  id: bigint;
  status: POSSessionStatus;
  /** Warehouse of the POS: the counter sale takes its stock from there. */
  warehouseId: bigint;
}

export interface CounterPaymentMethod {
  id: bigint;
  currencyId: bigint;
  requiresReference: boolean;
  isActive: boolean;
  /** The method's currency is the base currency (USD). */
  inBaseCurrency: boolean;
}

/** A payment collected at the till: VERIFIED by the cashier who took it, applied to the order. */
export interface NewCounterPayment {
  publicId: string;
  partnerId: bigint;
  paymentMethodId: bigint;
  posSessionId: bigint;
  currencyId: bigint;
  rateId: bigint;
  exchangeRateVes: string;
  amountOriginal: string;
  amountUsdEquivalent: string;
  referenceNumber: string | null;
  paymentDate: Date;
  cashierId: bigint;
  saleId: bigint;
  amountAppliedUsd: string;
}

export type CounterPayment = Payment & { saleIds: bigint[] };

export interface NewInvoice {
  documentNumber: string;
  saleId: bigint;
  partnerId: bigint;
  issueDate: Date;
  rateId: bigint;
  rate: string;
  totalUsd: string;
  totalVes: string;
  lines: Array<{
    productId: bigint;
    qty: string;
    unitPriceUsd: string;
    subtotalUsd: string;
    taxId: bigint | null;
    taxAmountUsd: string;
    /** subtotalUsd + taxAmountUsd */
    totalUsd: string;
  }>;
}

export interface CounterCreditTerms {
  paymentTermId: bigint;
  dueDate: Date;
  balanceDueUsd: string;
  creditOverrideBy: bigint | null;
  creditOverrideReason: string | null;
}

export interface CounterConfirmation {
  confirmedAt: Date;
  deliveredBy: bigint;
  credit?: CounterCreditTerms | null;
}

export interface CounterOrdersRepository {
  findByPublicId(publicId: string, tx?: Tx): Promise<CounterOrder | null>;
  findById(tx: Tx, id: bigint): Promise<CounterOrder | null>;
  lock(tx: Tx, id: bigint): Promise<void>;
  /** Counter orders (with a POS session), newest first; drafts are QUOTATION. */
  list(status: SaleStatus | null, skip: number, take: number): Promise<Sale[]>;
  posSession(id: bigint, tx?: Tx): Promise<PosSessionRow | null>;
  nextSaleSequence(tx: Tx): Promise<bigint>;
  nextInvoiceSequence(tx: Tx): Promise<bigint>;
  create(tx: Tx, data: NewCounterOrder): Promise<CounterOrder>;
  paymentMethod(id: bigint): Promise<CounterPaymentMethod | null>;
  findPayment(publicId: string, tx?: Tx): Promise<CounterPayment | null>;
  createPayment(tx: Tx, data: NewCounterPayment): Promise<CounterPayment>;
  /** USD applied to the order by its VERIFIED payments, one entry per payment. */
  appliedUsd(tx: Tx, saleId: bigint): Promise<string[]>;
  payments(saleId: bigint): Promise<Payment[]>;
  /**
   * QUOTATION to CONFIRMED and handed over (DELIVERED) at the counter; false when another request
   * confirmed it first.
   */
  confirm(tx: Tx, id: bigint, data: CounterConfirmation): Promise<boolean>;
  /** Issues the FC receipt with its lines and ties the order's payments to it. */
  createInvoice(tx: Tx, data: NewInvoice): Promise<Invoice>;
  invoices(saleId: bigint): Promise<Invoice[]>;
}
