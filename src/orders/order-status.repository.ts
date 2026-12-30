import type {
  DeliveryType,
  FulfillmentStatus,
  PaymentStatus,
  SaleStatus,
} from '../generated/prisma/client.js';

export const ORDER_STATUS_REPOSITORY = Symbol('ORDER_STATUS_REPOSITORY');

/** What the customer may see of an order: no costs, seller, credit override nor reservations. */
export interface OrderStatusRow {
  publicId: string;
  orderNumber: string;
  status: SaleStatus;
  fulfillmentStatus: FulfillmentStatus;
  deliveryType: DeliveryType;
  deliveryAddress: string | null;
  authorizedReceiver: string | null;
  isCreditSale: boolean;
  taxTotalUsd: string;
  taxTotalVes: string;
  totalUsd: string;
  totalVes: string;
  exchangeRateVes: string;
  balanceDueUsd: string;
  dueDate: Date | null;
  createdAt: Date;
  confirmedAt: Date | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  cancelledAt: Date | null;
  cancelReason: string | null;
  lines: Array<{
    productId: bigint;
    internalSku: string;
    name: string;
    qty: string;
    unitPriceUsd: string;
    unitPriceVes: string;
    subtotalUsd: string;
    subtotalVes: string;
    taxPct: string;
    taxAmountUsd: string;
    taxAmountVes: string;
  }>;
  payments: Array<{
    publicId: string;
    status: PaymentStatus;
    amountOriginal: string;
    amountUsdEquivalent: string;
    referenceNumber: string | null;
    paymentDate: Date;
    rejectionReason: string | null;
  }>;
}

export interface OrderStatusFilter {
  customerId: bigint;
  fulfillmentStatus?: FulfillmentStatus | null;
}

/** Read-only queries of a customer's orders (GC-08), always filtered by the owner in the query. */
export interface OrderStatusRepository {
  list(
    filter: OrderStatusFilter,
    skip: number,
    take: number,
  ): Promise<OrderStatusRow[]>;
  count(filter: OrderStatusFilter): Promise<number>;
  find(customerId: bigint, publicId: string): Promise<OrderStatusRow | null>;
}
