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

export interface PaymentForVerification {
  payment: Payment;
  inBaseCurrency: boolean;
  existingPartial: { id: bigint; saleId: bigint } | null;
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
  findSaleById(id: bigint, tx?: Tx): Promise<CreditSaleSummaryRow | null>;
  lockSale(tx: Tx, saleId: bigint): Promise<void>;
  lockPartner(tx: Tx, partnerId: bigint): Promise<void>;
  findPartnerBalance(partnerId: bigint, tx: Tx): Promise<Prisma.Decimal>;
  findPaymentMethodByCode(
    code: string,
    tx?: Tx,
  ): Promise<PaymentMethodRow | null>;
  findPaymentByPublicId(publicId: string, tx?: Tx): Promise<Payment | null>;
  findPaymentForVerification(
    publicId: string,
    tx: Tx,
  ): Promise<PaymentForVerification | null>;
  hasDuplicateReference(
    paymentMethodId: bigint,
    referenceNumber: string,
    tx?: Tx,
  ): Promise<boolean>;
  createReportedPayment(tx: Tx, data: NewReportedPayment): Promise<Payment>;
  /**
   * Conditional UPDATE WHERE id = paymentId AND status = 'REPORTED' (RT-04).
   * Returns false when another transaction already processed the payment.
   */
  markVerifiedConditional(
    tx: Tx,
    paymentId: bigint,
    data: {
      verifiedBy: bigint;
      verifiedAt: Date;
      rateId: bigint;
      exchangeRateVes: string;
      amountUsdEquivalent: string;
    },
  ): Promise<boolean>;
  markRejectedConditional(
    tx: Tx,
    paymentId: bigint,
    data: { rejectionReason: string; updatedAt: Date },
  ): Promise<boolean>;
  upsertPaymentPartial(
    tx: Tx,
    data: {
      existingPartialId: bigint | null;
      paymentId: bigint;
      saleId: bigint;
      amountAppliedUsd: string;
    },
  ): Promise<void>;
  updateBalancesOnVerify(
    tx: Tx,
    data: {
      saleId: bigint;
      newSaleBalanceUsd: string;
      partnerId: bigint;
      newPartnerBalanceUsd: string;
    },
  ): Promise<void>;
  /** Saves raw validated AI extraction JSON without touching status or balances (AF-04). */
  saveAiExtraction(
    paymentId: bigint,
    aiExtraction: Prisma.InputJsonValue,
    tx?: Tx,
  ): Promise<void>;
  listPayments(
    filter: PaymentsListFilter,
    skip: number,
    take: number,
  ): Promise<Payment[]>;
}
