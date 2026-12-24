import { Injectable } from '@nestjs/common';
import { lockRow } from '../common/audit.js';
import type { Tx } from '../common/transaction.js';
import type { Prisma, SaleStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CounterConfirmation,
  CounterOrder,
  CounterOrdersRepository,
  NewCounterOrder,
  NewCounterPayment,
  NewInvoice,
} from './counter-orders.repository.js';

const WITH_LINES = {
  saleLines: {
    select: {
      id: true,
      productId: true,
      qty: true,
      unitPriceUsd: true,
      subtotalUsd: true,
    },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.SaleInclude;

type Row = Prisma.SaleGetPayload<{ include: typeof WITH_LINES }>;

const toOrder = ({ saleLines, ...sale }: Row): CounterOrder => ({
  ...sale,
  lines: saleLines.map((l) => ({
    id: l.id,
    productId: l.productId,
    qty: l.qty.toString(),
    unitPriceUsd: l.unitPriceUsd.toString(),
    subtotalUsd: l.subtotalUsd.toString(),
  })),
});

const WITH_SALES = {
  paymentPartials: { select: { saleId: true } },
} as const satisfies Prisma.PaymentInclude;

/** Counter sales (GC-03): sales with a POS session. */
const COUNTER = { posSessionId: { not: null } } as const;

@Injectable()
export class PrismaCounterOrdersRepository implements CounterOrdersRepository {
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

  lock(tx: Tx, id: bigint) {
    return lockRow(tx, 'Sale', id);
  }

  list(status: SaleStatus | null, skip: number, take: number) {
    return this.prisma.sale.findMany({
      where: { ...COUNTER, ...(status ? { status } : {}) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  async posSession(id: bigint, tx?: Tx) {
    const row = await (tx ?? this.prisma).pOSSession.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        pos: { select: { warehouseId: true } },
      },
    });
    return (
      row && {
        id: row.id,
        status: row.status,
        warehouseId: row.pos.warehouseId,
      }
    );
  }

  async nextSaleSequence(tx: Tx): Promise<bigint> {
    const [row] = await tx.$queryRaw<
      { value: bigint }[]
    >`SELECT nextval('sale_order_number_seq') AS value`;
    return row.value;
  }

  async nextInvoiceSequence(tx: Tx): Promise<bigint> {
    const [row] = await tx.$queryRaw<
      { value: bigint }[]
    >`SELECT nextval('invoice_document_number_seq') AS value`;
    return row.value;
  }

  async create(tx: Tx, { lines, ...sale }: NewCounterOrder) {
    const row = await tx.sale.create({
      data: {
        ...sale,
        channel: 'COUNTER',
        status: 'QUOTATION',
        validUntil: null,
        saleLines: { create: lines },
      },
      include: WITH_LINES,
    });
    return toOrder(row);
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
    { saleId, amountAppliedUsd, cashierId, ...data }: NewCounterPayment,
  ) {
    const { paymentPartials, ...payment } = await tx.payment.create({
      data: {
        ...data,
        status: 'VERIFIED',
        reportedBy: cashierId,
        verifiedBy: cashierId,
        verifiedAt: data.paymentDate,
        paymentPartials: { create: { saleId, amountAppliedUsd } },
      },
      include: WITH_SALES,
    });
    return { ...payment, saleIds: paymentPartials.map((p) => p.saleId) };
  }

  async appliedUsd(tx: Tx, saleId: bigint) {
    const rows = await tx.paymentPartial.findMany({
      where: { saleId, payment: { status: 'VERIFIED' } },
      select: { amountAppliedUsd: true },
      orderBy: { id: 'asc' },
    });
    return rows.map((r) => r.amountAppliedUsd.toString());
  }

  payments(saleId: bigint) {
    return this.prisma.payment.findMany({
      where: { paymentPartials: { some: { saleId } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async confirm(tx: Tx, id: bigint, data: CounterConfirmation) {
    const credit = data.credit;
    const { count } = await tx.sale.updateMany({
      where: { id, status: 'QUOTATION', ...COUNTER },
      data: {
        status: 'CONFIRMED',
        confirmedAt: data.confirmedAt,
        // Handed over at the counter: the customer takes the goods.
        fulfillmentStatus: 'DELIVERED',
        deliveredAt: data.confirmedAt,
        deliveredBy: data.deliveredBy,
        isCreditSale: Boolean(credit),
        paymentTermId: credit ? credit.paymentTermId : null,
        dueDate: credit ? credit.dueDate : null,
        balanceDueUsd: credit ? credit.balanceDueUsd : 0,
        creditOverrideBy: credit ? credit.creditOverrideBy : null,
        creditOverrideReason: credit ? credit.creditOverrideReason : null,
        updatedAt: data.confirmedAt,
      },
    });
    return count === 1;
  }

  async createInvoice(tx: Tx, { lines, ...data }: NewInvoice) {
    const invoice = await tx.invoice.create({
      data: { ...data, type: 'FC', invoiceLines: { create: lines } },
    });
    await tx.paymentPartial.updateMany({
      where: { saleId: data.saleId, invoiceId: null },
      data: { invoiceId: invoice.id },
    });
    return invoice;
  }

  invoices(saleId: bigint) {
    return this.prisma.invoice.findMany({
      where: { saleId },
      orderBy: { id: 'asc' },
    });
  }

  async productCosts(tx: Tx, ids: bigint[]) {
    const rows = await tx.product.findMany({
      where: { id: { in: ids } },
      select: { id: true, costUsd: true },
    });
    return new Map(rows.map((r) => [r.id, r.costUsd.toFixed(2)]));
  }
}
