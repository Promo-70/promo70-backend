import { Prisma, type Payment } from '../../generated/prisma/client.js';
import type {
  CreditSaleSummaryRow,
  NewReportedPayment,
  PaymentMethodRow,
  PaymentsListFilter,
  PaymentsRepository,
} from '../payments.repository.js';

/** In-memory PaymentsRepository for unit tests (AF-02 RT-01 / RT-09). */
export class FakePaymentsRepository implements PaymentsRepository {
  private seq = 1n;
  readonly sales = new Map<string, CreditSaleSummaryRow>();
  readonly methods = new Map<string, PaymentMethodRow>();
  readonly payments = new Map<string, Payment>();

  seedSale(sale: CreditSaleSummaryRow) {
    this.sales.set(sale.publicId, sale);
  }

  seedMethod(method: PaymentMethodRow) {
    this.methods.set(method.code, method);
  }

  async listCreditOrders(
    partnerId: bigint,
    skip: number,
    take: number,
  ): Promise<CreditSaleSummaryRow[]> {
    return [...this.sales.values()]
      .filter(
        (s) =>
          s.customerId === partnerId &&
          s.isCreditSale &&
          s.status === 'CONFIRMED',
      )
      .slice(skip, skip + take);
  }

  async findSaleByPublicId(
    publicId: string,
  ): Promise<CreditSaleSummaryRow | null> {
    return this.sales.get(publicId) ?? null;
  }

  async findPaymentMethodByCode(
    code: string,
  ): Promise<PaymentMethodRow | null> {
    return this.methods.get(code) ?? null;
  }

  async findPaymentByPublicId(publicId: string): Promise<Payment | null> {
    return this.payments.get(publicId) ?? null;
  }

  async hasDuplicateReference(
    paymentMethodId: bigint,
    referenceNumber: string,
  ): Promise<boolean> {
    for (const p of this.payments.values()) {
      if (
        p.paymentMethodId === paymentMethodId &&
        p.referenceNumber === referenceNumber &&
        p.status !== 'REJECTED'
      ) {
        return true;
      }
    }
    return false;
  }

  async createReportedPayment(
    _tx: unknown,
    data: NewReportedPayment,
  ): Promise<Payment> {
    const now = new Date();
    const row: Payment = {
      id: this.seq++,
      publicId: data.publicId,
      partnerId: data.partnerId,
      paymentMethodId: data.paymentMethodId,
      posSessionId: null,
      currencyId: data.currencyId,
      rateId: data.rateId,
      exchangeRateVes: new Prisma.Decimal(data.exchangeRateVes),
      amountOriginal: new Prisma.Decimal(data.amountOriginal),
      amountUsdEquivalent: new Prisma.Decimal(data.amountUsdEquivalent),
      referenceNumber: data.referenceNumber,
      description: data.description,
      receiptImageUrl: data.receiptImageUrl,
      aiExtraction: null,
      status: 'REPORTED',
      paymentDate: data.paymentDate,
      reportedBy: data.reportedBy,
      verifiedBy: null,
      rejectionReason: null,
      verifiedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.payments.set(row.publicId, row);
    return row;
  }

  async listPayments(
    filter: PaymentsListFilter,
    skip: number,
    take: number,
  ): Promise<Payment[]> {
    return [...this.payments.values()]
      .filter((p) =>
        filter.partnerId === undefined || filter.partnerId === null
          ? true
          : p.partnerId === filter.partnerId,
      )
      .filter((p) => (!filter.status ? true : p.status === filter.status))
      .slice(skip, skip + take);
  }
}
