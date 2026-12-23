import type {
  Payment,
  PaymentStatus,
  Prisma,
  SaleStatus,
} from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';

export const PAYMENTS_REPOSITORY = Symbol('PAYMENTS_REPOSITORY');

export interface CreditSaleSummaryRow {
  id: bigint;
  publicId: string;
  orderNumber: string;
  customerId: bigint;
  isCreditSale: boolean;
  status: SaleStatus;
  totalUsd: Prisma.Decimal;
  balanceDueUsd: Prisma.Decimal;
  dueDate: Date | null;
  confirmedAt: Date | null;
}

export interface PaymentMethodRow {
  id: bigint;
  code: string;
  currencyId: bigint;
  requiresReference: boolean;
  isActive: boolean;
  inBaseCurrency: boolean;
}

export interface NewReportedPayment {
  publicId: string;
  partnerId: bigint;
  paymentMethodId: bigint;
  currencyId: bigint;
  rateId: bigint;
  exchangeRateVes: string;
  amountOriginal: string;
  amountUsdEquivalent: string;
  referenceNumber: string | null;
  description: string;
  receiptImageUrl: string | null;
  paymentDate: Date;
  reportedBy: bigint;
}

export interface PaymentsListFilter {
  partnerId?: bigint | null;
  status?: PaymentStatus | null;
}

export interface PaymentsRepository {
  listCreditOrders(
    partnerId: bigint,
    skip: number,
    take: number,
  ): Promise<CreditSaleSummaryRow[]>;
  findSaleByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<CreditSaleSummaryRow | null>;
  findPaymentMethodByCode(
    code: string,
    tx?: Tx,
  ): Promise<PaymentMethodRow | null>;
  findPaymentByPublicId(publicId: string, tx?: Tx): Promise<Payment | null>;
  hasDuplicateReference(
    paymentMethodId: bigint,
    referenceNumber: string,
    tx?: Tx,
  ): Promise<boolean>;
  createReportedPayment(tx: Tx, data: NewReportedPayment): Promise<Payment>;
  listPayments(
    filter: PaymentsListFilter,
    skip: number,
    take: number,
  ): Promise<Payment[]>;
}
