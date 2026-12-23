import { Prisma, type Payment } from '../../generated/prisma/client.js';
import type {
  CreditSaleSummaryRow,
  NewReportedPayment,
  PaymentForVerification,
  PaymentMethodRow,
  PaymentsListFilter,
  PaymentsRepository,
} from '../payments.repository.js';

/** In-memory PaymentsRepository for unit tests (AF-02/AF-03). */
export class FakePaymentsRepository implements PaymentsRepository {
  private seq = 1n;
  private partialSeq = 1n;
  readonly sales = new Map<string, CreditSaleSummaryRow>();
  readonly methods = new Map<string, PaymentMethodRow>();
  readonly payments = new Map<string, Payment>();
  readonly partnerBalances = new Map<bigint, Prisma.Decimal>();
  readonly partials = new Map<
    bigint,
    { id: bigint; paymentId: bigint; saleId: bigint; amountAppliedUsd: string }
  >();
  readonly lockedSaleIds: bigint[] = [];
  readonly lockedPartnerIds: bigint[] = [];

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

  async findSaleById(id: bigint): Promise<CreditSaleSummaryRow | null> {
    for (const s of this.sales.values()) {
      if (s.id === id) return s;
    }
    return null;
  }

  async lockSale(_tx: unknown, saleId: bigint): Promise<void> {
    this.lockedSaleIds.push(saleId);
  }

  async lockPartner(_tx: unknown, partnerId: bigint): Promise<void> {
    this.lockedPartnerIds.push(partnerId);
  }

  async findPartnerBalance(partnerId: bigint): Promise<Prisma.Decimal> {
    return this.partnerBalances.get(partnerId) ?? new Prisma.Decimal('0.00');
  }

  async findPaymentMethodByCode(
    code: string,
  ): Promise<PaymentMethodRow | null> {
    return this.methods.get(code) ?? null;
  }

  async findPaymentByPublicId(publicId: string): Promise<Payment | null> {
    return this.payments.get(publicId) ?? null;
  }

  async findPaymentForVerification(
    publicId: string,
  ): Promise<PaymentForVerification | null> {
    const payment = this.payments.get(publicId);
    if (!payment) return null;
    const method = [...this.methods.values()].find(
      (m) => m.id === payment.paymentMethodId,
    );
    const partial = [...this.partials.values()].find(
      (p) => p.paymentId === payment.id,
    );
    return {
      payment: { ...payment },
      inBaseCurrency: method ? method.inBaseCurrency : true,
      existingPartial: partial
        ? { id: partial.id, saleId: partial.saleId }
        : null,
    };
  }

  async markVerifiedConditional(
    _tx: unknown,
    paymentId: bigint,
    data: {
      verifiedBy: bigint;
      verifiedAt: Date;
      rateId: bigint;
      exchangeRateVes: string;
      amountUsdEquivalent: string;
    },
  ): Promise<boolean> {
    for (const [key, p] of this.payments) {
      if (p.id === paymentId) {
        if (p.status !== 'REPORTED') return false;
        this.payments.set(key, {
          ...p,
          status: 'VERIFIED',
          verifiedBy: data.verifiedBy,
          verifiedAt: data.verifiedAt,
          rateId: data.rateId,
          exchangeRateVes: new Prisma.Decimal(data.exchangeRateVes),
          amountUsdEquivalent: new Prisma.Decimal(data.amountUsdEquivalent),
          updatedAt: data.verifiedAt,
        });
        return true;
      }
    }
    return false;
  }

  async markRejectedConditional(
    _tx: unknown,
    paymentId: bigint,
    data: { rejectionReason: string; updatedAt: Date },
  ): Promise<boolean> {
    for (const [key, p] of this.payments) {
      if (p.id === paymentId) {
        if (p.status !== 'REPORTED') return false;
        this.payments.set(key, {
          ...p,
          status: 'REJECTED',
          rejectionReason: data.rejectionReason,
          verifiedBy: null,
          verifiedAt: null,
          updatedAt: data.updatedAt,
        });
        return true;
      }
    }
    return false;
  }

  async upsertPaymentPartial(
    _tx: unknown,
    data: {
      existingPartialId: bigint | null;
      paymentId: bigint;
      saleId: bigint;
      amountAppliedUsd: string;
    },
  ): Promise<void> {
    const id = data.existingPartialId ?? this.partialSeq++;
    this.partials.set(id, {
      id,
      paymentId: data.paymentId,
      saleId: data.saleId,
      amountAppliedUsd: data.amountAppliedUsd,
    });
  }

  async updateBalancesOnVerify(
    _tx: unknown,
    data: {
      saleId: bigint;
      newSaleBalanceUsd: string;
      partnerId: bigint;
      newPartnerBalanceUsd: string;
    },
  ): Promise<void> {
    for (const [key, s] of this.sales) {
      if (s.id === data.saleId) {
        this.sales.set(key, {
          ...s,
          balanceDueUsd: new Prisma.Decimal(data.newSaleBalanceUsd),
        });
      }
    }
    this.partnerBalances.set(
      data.partnerId,
      new Prisma.Decimal(data.newPartnerBalanceUsd),
    );
  }

  async saveAiExtraction(
    paymentId: bigint,
    aiExtraction: Prisma.InputJsonValue,
  ): Promise<void> {
    for (const [key, p] of this.payments) {
      if (p.id === paymentId) {
        this.payments.set(key, {
          ...p,
          aiExtraction: aiExtraction as Prisma.JsonValue,
        });
      }
    }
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
