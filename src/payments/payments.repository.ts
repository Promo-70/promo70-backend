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
  /** Order the customer pays: the PaymentPartial is created with the payment (AF-02 RF-02). */
  saleId: bigint;
  /** Provisional amount applied to the order; re-fixed on verification (AF-03). */
  amountAppliedUsd: string;
}

/** A payment with the orders its PaymentPartial rows link it to. */
export type PaymentWithSales = Payment & { saleIds: bigint[] };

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
  /** The payment and the orders it is applied to (idempotency of a report, AF-02). */
  findPaymentWithSales(
    publicId: string,
    tx?: Tx,
  ): Promise<PaymentWithSales | null>;
  /**
   * USD still pending verification on an order: sum of the PaymentPartial amounts of its REPORTED
   * payments. Reporting more than `balance - pending` is refused (AF-02 RF-04).
   */
  reportedPendingUsd(tx: Tx, saleId: bigint): Promise<Prisma.Decimal>;
  /** USD already applied to an order by VERIFIED payments other than `excludePaymentId`. */
  verifiedAppliedUsd(
    tx: Tx,
    saleId: bigint,
    excludePaymentId: bigint,
  ): Promise<Prisma.Decimal>;
  findPaymentForVerification(
    publicId: string,
    tx: Tx,
  ): Promise<PaymentForVerification | null>;
  /** Another non-rejected payment of the same method has this reference (AF-02 RF-05). */
  hasDuplicateReference(
    paymentMethodId: bigint,
    referenceNumber: string,
    tx?: Tx,
    excludePaymentId?: bigint,
  ): Promise<boolean>;
  /**
   * Of these payments, the ones with a reference that another non-rejected payment of the same
   * method also carries (AF-02 RF-05), in one query for a whole list.
   */
  paymentsWithDuplicateReference(paymentIds: bigint[]): Promise<Set<bigint>>;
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
  /** Locks the payment row (SELECT ... FOR UPDATE) and returns it as it is now. */
  lockPayment(tx: Tx, paymentId: bigint): Promise<Payment | null>;
  /**
   * Saves the validated AI extraction JSON on a REPORTED payment without touching status or
   * balances (AF-04). Returns false when the payment is no longer REPORTED.
   */
  saveAiExtraction(
    tx: Tx,
    paymentId: bigint,
    aiExtraction: Prisma.InputJsonValue,
  ): Promise<boolean>;
  listPayments(
    filter: PaymentsListFilter,
    skip: number,
    take: number,
  ): Promise<Payment[]>;
}
