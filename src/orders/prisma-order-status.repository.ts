import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  OrderStatusFilter,
  OrderStatusRepository,
  OrderStatusRow,
} from './order-status.repository.js';

const SELECT = {
  publicId: true,
  orderNumber: true,
  status: true,
  fulfillmentStatus: true,
  deliveryType: true,
  deliveryAddress: true,
  authorizedReceiver: true,
  isCreditSale: true,
  taxTotalUsd: true,
  taxTotalVes: true,
  totalUsd: true,
  totalVes: true,
  exchangeRateVes: true,
  balanceDueUsd: true,
  dueDate: true,
  createdAt: true,
  confirmedAt: true,
  sentAt: true,
  deliveredAt: true,
  cancelledAt: true,
  cancelReason: true,
  saleLines: {
    orderBy: { id: 'asc' },
    select: {
      productId: true,
      qty: true,
      unitPriceUsd: true,
      unitPriceVes: true,
      subtotalUsd: true,
      subtotalVes: true,
      taxPct: true,
      taxAmountUsd: true,
      taxAmountVes: true,
      product: { select: { internalSku: true, name: true } },
    },
  },
  paymentPartials: {
    orderBy: { id: 'asc' },
    select: {
      payment: {
        select: {
          publicId: true,
          status: true,
          amountOriginal: true,
          amountUsdEquivalent: true,
          referenceNumber: true,
          paymentDate: true,
          rejectionReason: true,
        },
      },
    },
  },
} as const satisfies Prisma.SaleSelect;

type Selected = Prisma.SaleGetPayload<{ select: typeof SELECT }>;

/** One query per call, lines and payments included; the owner filter is part of the WHERE. */
@Injectable()
export class PrismaOrderStatusRepository implements OrderStatusRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(filter: OrderStatusFilter, skip: number, take: number) {
    const rows = await this.prisma.sale.findMany({
      where: where(filter),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
      select: SELECT,
    });
    return rows.map(toRow);
  }

  count(filter: OrderStatusFilter) {
    return this.prisma.sale.count({ where: where(filter) });
  }

  async find(customerId: bigint, publicId: string) {
    const row = await this.prisma.sale.findFirst({
      where: { publicId, customerId, status: { not: 'QUOTATION' } },
      select: SELECT,
    });
    return row && toRow(row);
  }
}

function where(filter: OrderStatusFilter): Prisma.SaleWhereInput {
  return {
    customerId: filter.customerId,
    status: { not: 'QUOTATION' },
    ...(filter.fulfillmentStatus
      ? { fulfillmentStatus: filter.fulfillmentStatus }
      : {}),
  };
}

function toRow({ saleLines, paymentPartials, ...sale }: Selected): OrderStatusRow {
  return {
    ...sale,
    taxTotalUsd: sale.taxTotalUsd.toString(),
    taxTotalVes: sale.taxTotalVes.toString(),
    totalUsd: sale.totalUsd.toString(),
    totalVes: sale.totalVes.toString(),
    exchangeRateVes: sale.exchangeRateVes.toString(),
    balanceDueUsd: sale.balanceDueUsd.toString(),
    lines: saleLines.map(({ product, ...line }) => ({
      productId: line.productId,
      internalSku: product.internalSku,
      name: product.name,
      qty: line.qty.toString(),
      unitPriceUsd: line.unitPriceUsd.toString(),
      unitPriceVes: line.unitPriceVes.toString(),
      subtotalUsd: line.subtotalUsd.toString(),
      subtotalVes: line.subtotalVes.toString(),
      taxPct: line.taxPct.toString(),
      taxAmountUsd: line.taxAmountUsd.toString(),
      taxAmountVes: line.taxAmountVes.toString(),
    })),
    payments: paymentPartials.map(({ payment }) => ({
      ...payment,
      amountOriginal: payment.amountOriginal.toString(),
      amountUsdEquivalent: payment.amountUsdEquivalent.toString(),
    })),
  };
}
