import { Injectable } from '@nestjs/common';
import { lockRow } from '../common/audit.js';
import type { Tx } from '../common/transaction.js';
import type {
  FulfillmentStatus,
  PaymentStatus,
  Prisma,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  FulfillmentChange,
  NewOrder,
  PurchasedProduct,
  NewPayment,
  NewReservation,
  OrderCancellation,
  OrderFilter,
  OrdersRepository,
  OrderWithLines,
  ReleaseReason,
} from './orders.repository.js';
import { termDays, type Delivery } from './orders.rules.js';

const WITH_LINES = {
  saleLines: {
    select: { id: true, productId: true, qty: true },
    orderBy: { id: 'asc' },
  },
  stockReservations: {
    select: {
      id: true,
      saleLineId: true,
      productId: true,
      locationId: true,
      qty: true,
      status: true,
      expiresAt: true,
    },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.SaleInclude;

type Row = Prisma.SaleGetPayload<{ include: typeof WITH_LINES }>;

const toOrder = ({
  saleLines,
  stockReservations,
  ...sale
}: Row): OrderWithLines => ({
  ...sale,
  lines: saleLines.map((l) => ({ ...l, qty: l.qty.toString() })),
  reservations: stockReservations.map((r) => ({ ...r, qty: r.qty.toString() })),
});

const WITH_SALES = {
  paymentPartials: { select: { saleId: true } },
} as const satisfies Prisma.PaymentInclude;

@Injectable()
export class PrismaOrdersRepository implements OrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByPublicId(publicId: string, tx?: Tx) {
    const row = await (tx ?? this.prisma).sale.findUnique({
      where: { publicId },
      include: WITH_LINES,
    });
    return row && toOrder(row);
  }

  async findById(tx: Tx, id: bigint) {
    const row = await tx.sale.findUnique({
      where: { id },
      include: WITH_LINES,
    });
    return row && toOrder(row);
  }

  list(filter: OrderFilter, skip: number, take: number) {
    return this.prisma.sale.findMany({
      where: where(filter),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  count(filter: OrderFilter) {
    return this.prisma.sale.count({ where: where(filter) });
  }

  async nextSaleSequence(tx: Tx): Promise<bigint> {
    const [row] = await tx.$queryRaw<
      { value: bigint }[]
    >`SELECT nextval('sale_order_number_seq') AS value`;
    return row.value;
  }

  async create(tx: Tx, { lines, ...sale }: NewOrder, now: Date) {
    const row = await tx.sale.create({
      data: {
        ...sale,
        status: 'CONFIRMED',
        fulfillmentStatus: 'RECEIVED',
        confirmedAt: now,
        saleLines: { create: lines },
      },
      include: WITH_LINES,
    });
    return toOrder(row);
  }

  async confirmQuote(
    tx: Tx,
    id: bigint,
    data: Delivery & { channel: NewOrder['channel'] },
    now: Date,
  ) {
    const { count } = await tx.sale.updateMany({
      where: { id, status: 'QUOTATION', validUntil: { gt: now } },
      data: {
        ...data,
        status: 'CONFIRMED',
        fulfillmentStatus: 'RECEIVED',
        confirmedAt: now,
        updatedAt: now,
      },
    });
    return count === 1;
  }

  lock(tx: Tx, id: bigint) {
    return lockRow(tx, 'Sale', id);
  }

  async addReservations(tx: Tx, rows: NewReservation[]) {
    await tx.stockReservation.createMany({ data: rows });
  }

  async markReleased(tx: Tx, id: bigint, reason: ReleaseReason, now: Date) {
    const { count } = await tx.stockReservation.updateMany({
      where: { id, status: 'ACTIVE' },
      data: { status: 'RELEASED', releaseReason: reason, updatedAt: now },
    });
    return count === 1;
  }

  async markConsumed(tx: Tx, id: bigint, moveId: bigint, now: Date) {
    const { count } = await tx.stockReservation.updateMany({
      where: { id, status: 'ACTIVE' },
      data: { status: 'CONSUMED', consumedMoveId: moveId, updatedAt: now },
    });
    return count === 1;
  }

  async expiredSaleIds(now: Date, limit: number) {
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT r.sale_id AS id
        FROM "StockReservation" r
       WHERE r.status = 'ACTIVE' AND r.expires_at <= ${now}
         AND NOT EXISTS (
           SELECT 1 FROM "PaymentPartial" pp
             JOIN "Payment" p ON p.id = pp.payment_id
            WHERE pp.sale_id = r.sale_id AND p.status = 'VERIFIED')
       GROUP BY r.sale_id
       ORDER BY min(r.expires_at)
       LIMIT ${limit}`;
    return rows.map((r) => r.id);
  }

  lockPayments(tx: Tx, saleId: bigint) {
    return tx.$queryRaw<Array<{ id: bigint; status: PaymentStatus }>>`
      SELECT p.id, p.status FROM "Payment" p
      JOIN "PaymentPartial" pp ON pp.payment_id = p.id
      WHERE pp.sale_id = ${saleId}
      ORDER BY p.id
      FOR UPDATE OF p`;
  }

  async rejectReportedPayments(
    tx: Tx,
    saleId: bigint,
    reason: string,
    now: Date,
  ) {
    const { count } = await tx.payment.updateMany({
      where: { status: 'REPORTED', paymentPartials: { some: { saleId } } },
      data: { status: 'REJECTED', rejectionReason: reason, updatedAt: now },
    });
    return count;
  }

  async cancel(tx: Tx, id: bigint, data: OrderCancellation) {
    const { count } = await tx.sale.updateMany({
      where: { id, status: 'CONFIRMED', fulfillmentStatus: 'RECEIVED' },
      data: {
        ...data,
        status: 'CANCELLED',
        fulfillmentStatus: 'CANCELLED',
        updatedAt: data.cancelledAt,
      },
    });
    return count === 1;
  }

  async hasVerifiedPayment(tx: Tx, saleId: bigint) {
    const found = await tx.paymentPartial.findFirst({
      where: { saleId, payment: { status: 'VERIFIED' } },
      select: { id: true },
    });
    return found != null;
  }

  async paymentMethod(id: bigint) {
    const row = await this.prisma.paymentMethod.findUnique({
      where: { id },
      select: {
        id: true,
        currencyId: true,
        requiresReference: true,
        isActive: true,
        currency: { select: { isBase: true } },
      },
    });
    if (!row) return null;
    const { currency, ...method } = row;
    return { ...method, inBaseCurrency: currency.isBase };
  }

  async findPayment(publicId: string, tx?: Tx) {
    const row = await (tx ?? this.prisma).payment.findUnique({
      where: { publicId },
      include: WITH_SALES,
    });
    if (!row) return null;
    const { paymentPartials, ...payment } = row;
    return { ...payment, saleIds: paymentPartials.map((p) => p.saleId) };
  }

  async createPayment(
    tx: Tx,
    { saleId, amountAppliedUsd, ...data }: NewPayment,
  ) {
    const { paymentPartials, ...payment } = await tx.payment.create({
      data: {
        ...data,
        status: 'REPORTED',
        paymentPartials: { create: { saleId, amountAppliedUsd } },
      },
      include: WITH_SALES,
    });
    return { ...payment, saleIds: paymentPartials.map((p) => p.saleId) };
  }

  payments(saleId: bigint) {
    return this.prisma.payment.findMany({
      where: { paymentPartials: { some: { saleId } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async verifiedUsd(tx: Tx, saleId: bigint) {
    const { _sum } = await tx.paymentPartial.aggregate({
      where: { saleId, payment: { status: 'VERIFIED' } },
      _sum: { amountAppliedUsd: true },
    });
    return _sum.amountAppliedUsd?.toString() ?? '0';
  }

  async setFulfillment(
    tx: Tx,
    id: bigint,
    from: FulfillmentStatus,
    data: FulfillmentChange,
  ) {
    const { count } = await tx.sale.updateMany({
      where: { id, status: 'CONFIRMED', fulfillmentStatus: from },
      data: { ...data, updatedAt: new Date() },
    });
    return count === 1;
  }

  async termDays(tx: Tx, saleId: bigint) {
    const sale = await tx.sale.findUnique({
      where: { id: saleId },
      select: {
        paymentTerm: {
          select: { paymentTermLines: { select: { daysDue: true } } },
        },
        customer: {
          select: {
            paymentTerm: {
              select: { paymentTermLines: { select: { daysDue: true } } },
            },
          },
        },
      },
    });
    const term = sale?.paymentTerm ?? sale?.customer.paymentTerm;
    return term ? termDays(term.paymentTermLines) : null;
  }

  toDispatch(status: FulfillmentStatus, skip: number, take: number) {
    return this.prisma.sale.findMany({
      where: { status: 'CONFIRMED', fulfillmentStatus: status },
      orderBy: [{ confirmedAt: 'asc' }, { id: 'asc' }],
      skip,
      take,
    });
  }

  purchaseHistory(customerId: bigint, skip: number, take: number) {
    return this.prisma.$queryRaw<PurchasedProduct[]>`
      SELECT p.id AS "productId", p.internal_sku AS "internalSku", p.name,
             count(DISTINCT s.id)::int AS "timesPurchased",
             sum(l.qty)::text AS "totalQty",
             (array_agg(l.qty::text ORDER BY s.confirmed_at DESC, l.id DESC))[1] AS "lastQty",
             max(s.confirmed_at) AS "lastPurchasedAt"
        FROM "SaleLine" l
        JOIN "Sale" s ON s.id = l.sale_id
        JOIN "Product" p ON p.id = l.product_id
       WHERE s.customer_id = ${customerId} AND s.status = 'CONFIRMED' AND p.is_active
       GROUP BY p.id
       ORDER BY max(s.confirmed_at) DESC, p.id
       LIMIT ${take} OFFSET ${skip}`;
  }

  async clientCar(publicId: string) {
    const row = await this.prisma.clientCar.findUnique({
      where: { publicId },
      select: {
        partnerId: true,
        isActive: true,
        car: {
          select: {
            id: true,
            yearFrom: true,
            carModel: { select: { id: true, carBrandId: true } },
          },
        },
      },
    });
    return (
      row && {
        partnerId: row.partnerId,
        isActive: row.isActive,
        carId: row.car.id,
        brandId: row.car.carModel.carBrandId,
        modelId: row.car.carModel.id,
        yearFrom: row.car.yearFrom,
      }
    );
  }

  async draftProducts(ids: bigint[]) {
    const rows = await this.prisma.product.findMany({
      where: { id: { in: ids }, isActive: true },
      select: {
        id: true,
        internalSku: true,
        name: true,
        qtyAvailable: true,
        qtyReserved: true,
      },
    });
    return rows.map((r) => ({
      ...r,
      qtyAvailable: r.qtyAvailable.toString(),
      qtyReserved: r.qtyReserved.toString(),
    }));
  }

  async productCosts(tx: Tx, ids: bigint[]) {
    const rows = await tx.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, costUsd: true },
    });
    return new Map(rows.map((r) => [r.id, r.costUsd.toFixed(2)]));
  }
}

function where(filter: OrderFilter): Prisma.SaleWhereInput {
  return {
    status: { not: 'QUOTATION' },
    ...(filter.customerId != null ? { customerId: filter.customerId } : {}),
  };
}
