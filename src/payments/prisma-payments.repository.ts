import { Injectable } from '@nestjs/common';
import type { Payment } from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreditSaleSummaryRow,
  NewReportedPayment,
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
