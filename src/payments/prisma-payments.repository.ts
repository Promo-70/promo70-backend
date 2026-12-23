import { Injectable } from '@nestjs/common';
import type { Payment, Prisma } from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreditSaleSummaryRow,
  NewReportedPayment,
  PaymentForVerification,
  PaymentMethodRow,
  PaymentsListFilter,
  PaymentsRepository,
} from './payments.repository.js';

@Injectable()
export class PrismaPaymentsRepository implements PaymentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  listCreditOrders(
    partnerId: bigint,
    skip: number,
    take: number,
  ): Promise<CreditSaleSummaryRow[]> {
    return this.prisma.sale.findMany({
      where: {
        customerId: partnerId,
        isCreditSale: true,
        status: 'CONFIRMED',
      },
      orderBy: [{ dueDate: 'asc' }, { confirmedAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
      select: {
        id: true,
        publicId: true,
        orderNumber: true,
        customerId: true,
        isCreditSale: true,
        status: true,
        totalUsd: true,
        balanceDueUsd: true,
        dueDate: true,
        confirmedAt: true,
      },
    });
  }

  findSaleByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<CreditSaleSummaryRow | null> {
    const client = tx ?? this.prisma;
    return client.sale.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
        orderNumber: true,
        customerId: true,
        isCreditSale: true,
        status: true,
        totalUsd: true,
        balanceDueUsd: true,
        dueDate: true,
        confirmedAt: true,
      },
    });
  }

  findSaleById(id: bigint, tx?: Tx): Promise<CreditSaleSummaryRow | null> {
    const client = tx ?? this.prisma;
    return client.sale.findUnique({
      where: { id },
      select: {
        id: true,
        publicId: true,
        orderNumber: true,
        customerId: true,
        isCreditSale: true,
        status: true,
        totalUsd: true,
        balanceDueUsd: true,
        dueDate: true,
        confirmedAt: true,
      },
    });
  }

  async lockSale(tx: Tx, saleId: bigint): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "Sale" WHERE id = ${saleId} FOR UPDATE`;
  }

  async lockPartner(tx: Tx, partnerId: bigint): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "Partner" WHERE id = ${partnerId} FOR UPDATE`;
  }

  async findPartnerBalance(partnerId: bigint, tx: Tx) {
    const row = await tx.partner.findUniqueOrThrow({
      where: { id: partnerId },
      select: { currentBalanceUsd: true },
    });
    return row.currentBalanceUsd;
  }

  async findPaymentMethodByCode(
    code: string,
    tx?: Tx,
  ): Promise<PaymentMethodRow | null> {
    const client = tx ?? this.prisma;
    const row = await client.paymentMethod.findUnique({
      where: { code },
      select: {
        id: true,
        code: true,
        currencyId: true,
        requiresReference: true,
        isActive: true,
        currency: { select: { isBase: true } },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      currencyId: row.currencyId,
      requiresReference: row.requiresReference,
      isActive: row.isActive,
      inBaseCurrency: row.currency.isBase,
    };
  }

  findPaymentByPublicId(publicId: string, tx?: Tx): Promise<Payment | null> {
    const client = tx ?? this.prisma;
    return client.payment.findUnique({ where: { publicId } });
  }

  async findPaymentForVerification(
    publicId: string,
    tx: Tx,
  ): Promise<PaymentForVerification | null> {
    const row = await tx.payment.findUnique({
      where: { publicId },
      include: {
        currency: { select: { isBase: true } },
        paymentPartials: {
          select: { id: true, saleId: true },
          take: 1,
          orderBy: { id: 'asc' },
        },
      },
    });
    if (!row) return null;
    const { currency, paymentPartials, ...payment } = row;
    return {
      payment,
      inBaseCurrency: currency.isBase,
      existingPartial: paymentPartials[0] ?? null,
    };
  }

  async hasDuplicateReference(
    paymentMethodId: bigint,
    referenceNumber: string,
    tx?: Tx,
  ): Promise<boolean> {
    const client = tx ?? this.prisma;
    const existing = await client.payment.findFirst({
      where: {
        paymentMethodId,
        referenceNumber,
        status: { not: 'REJECTED' },
      },
      select: { id: true },
    });
    return existing !== null;
  }

  createReportedPayment(tx: Tx, data: NewReportedPayment): Promise<Payment> {
    return tx.payment.create({
      data: {
        publicId: data.publicId,
        partnerId: data.partnerId,
        paymentMethodId: data.paymentMethodId,
        currencyId: data.currencyId,
        rateId: data.rateId,
        exchangeRateVes: data.exchangeRateVes,
        amountOriginal: data.amountOriginal,
        amountUsdEquivalent: data.amountUsdEquivalent,
        referenceNumber: data.referenceNumber,
        description: data.description,
        receiptImageUrl: data.receiptImageUrl,
        status: 'REPORTED',
        paymentDate: data.paymentDate,
        reportedBy: data.reportedBy,
      },
    });
  }

  async markVerifiedConditional(
    tx: Tx,
    paymentId: bigint,
    data: {
      verifiedBy: bigint;
      verifiedAt: Date;
      rateId: bigint;
      exchangeRateVes: string;
      amountUsdEquivalent: string;
    },
  ): Promise<boolean> {
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, status: 'REPORTED' },
      data: {
        status: 'VERIFIED',
        verifiedBy: data.verifiedBy,
        verifiedAt: data.verifiedAt,
        rateId: data.rateId,
        exchangeRateVes: data.exchangeRateVes,
        amountUsdEquivalent: data.amountUsdEquivalent,
        updatedAt: data.verifiedAt,
      },
    });
    return count === 1;
  }

  async markRejectedConditional(
    tx: Tx,
    paymentId: bigint,
    data: { rejectionReason: string; updatedAt: Date },
  ): Promise<boolean> {
    const { count } = await tx.payment.updateMany({
      where: { id: paymentId, status: 'REPORTED' },
      data: {
        status: 'REJECTED',
        rejectionReason: data.rejectionReason,
        verifiedBy: null,
        verifiedAt: null,
        updatedAt: data.updatedAt,
      },
    });
    return count === 1;
  }

  async upsertPaymentPartial(
    tx: Tx,
    data: {
      existingPartialId: bigint | null;
      paymentId: bigint;
      saleId: bigint;
      amountAppliedUsd: string;
    },
  ): Promise<void> {
    if (data.existingPartialId !== null) {
      await tx.paymentPartial.update({
        where: { id: data.existingPartialId },
        data: { amountAppliedUsd: data.amountAppliedUsd, appliedAt: new Date() },
      });
      return;
    }
    await tx.paymentPartial.create({
      data: {
        paymentId: data.paymentId,
        saleId: data.saleId,
        amountAppliedUsd: data.amountAppliedUsd,
      },
    });
  }

  async updateBalancesOnVerify(
    tx: Tx,
    data: {
      saleId: bigint;
      newSaleBalanceUsd: string;
      partnerId: bigint;
      newPartnerBalanceUsd: string;
    },
  ): Promise<void> {
    const now = new Date();
    await tx.sale.update({
      where: { id: data.saleId },
      data: { balanceDueUsd: data.newSaleBalanceUsd, updatedAt: now },
    });
    await tx.partner.update({
      where: { id: data.partnerId },
      data: { currentBalanceUsd: data.newPartnerBalanceUsd, updatedAt: now },
    });
  }

  async saveAiExtraction(
    paymentId: bigint,
    aiExtraction: Prisma.InputJsonValue,
    tx?: Tx,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    await client.payment.update({
      where: { id: paymentId },
      data: { aiExtraction, updatedAt: new Date() },
    });
  }

  listPayments(
    filter: PaymentsListFilter,
    skip: number,
    take: number,
  ): Promise<Payment[]> {
    return this.prisma.payment.findMany({
      where: {
        ...(filter.partnerId !== undefined && filter.partnerId !== null
          ? { partnerId: filter.partnerId }
          : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }
}
