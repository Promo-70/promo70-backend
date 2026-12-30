import type {
  OrderStatusFilter,
  OrderStatusRepository,
  OrderStatusRow,
} from '../order-status.repository.js';

/** In-memory order status rows by customer, for OrderStatusService tests. */
export class FakeOrderStatusRepository implements OrderStatusRepository {
  rows: Array<OrderStatusRow & { customerId: bigint }> = [];

  add(customerId: bigint, row: Partial<OrderStatusRow> & { publicId: string }) {
    const full: OrderStatusRow & { customerId: bigint } = {
      customerId,
      orderNumber: `V-${this.rows.length + 1}`,
      status: 'CONFIRMED',
      fulfillmentStatus: 'RECEIVED',
      deliveryType: 'PICKUP',
      deliveryAddress: null,
      authorizedReceiver: null,
      isCreditSale: false,
      taxTotalUsd: '0.00',
      taxTotalVes: '0.00',
      totalUsd: '10.00',
      totalVes: '400.00',
      exchangeRateVes: '40.000000',
      balanceDueUsd: '0.00',
      dueDate: null,
      createdAt: new Date(Date.UTC(2026, 11, 1, 12) + this.rows.length * 60_000),
      confirmedAt: null,
      sentAt: null,
      deliveredAt: null,
      cancelledAt: null,
      cancelReason: null,
      lines: [],
      payments: [],
      ...row,
    };
    this.rows.push(full);
    return full;
  }

  private matching(filter: OrderStatusFilter) {
    return this.rows
      .filter(
        (r) =>
          r.customerId === filter.customerId &&
          r.status !== 'QUOTATION' &&
          (!filter.fulfillmentStatus ||
            r.fulfillmentStatus === filter.fulfillmentStatus),
      )
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  list(filter: OrderStatusFilter, skip: number, take: number) {
    return Promise.resolve(
      this.matching(filter)
        .slice(skip, skip + take)
        .map(({ customerId: _customerId, ...row }) => row),
    );
  }

  count(filter: OrderStatusFilter) {
    return Promise.resolve(this.matching(filter).length);
  }

  find(customerId: bigint, publicId: string) {
    const row = this.rows.find(
      (r) =>
        r.customerId === customerId &&
        r.publicId === publicId &&
        r.status !== 'QUOTATION',
    );
    if (!row) return Promise.resolve(null);
    const { customerId: _customerId, ...rest } = row;
    return Promise.resolve(rest);
  }
}
