import { Injectable } from '@nestjs/common';
import { lockRow } from '../common/audit.js';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CancelSaleRepository,
  NewCreditNote,
  SaleAnnulment,
} from './cancel-sale.repository.js';

@Injectable()
export class PrismaCancelSaleRepository implements CancelSaleRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByPublicId(publicId: string) {
    return this.prisma.sale.findUnique({ where: { publicId } });
  }

  findById(tx: Tx, id: bigint) {
    return tx.sale.findUnique({ where: { id } });
  }

  lock(tx: Tx, id: bigint) {
    return lockRow(tx, 'Sale', id);
  }

  async activeReservations(tx: Tx, saleId: bigint) {
    const rows = await tx.stockReservation.findMany({
      where: { saleId, status: 'ACTIVE' },
      orderBy: { id: 'asc' },
      select: { id: true, productId: true, locationId: true, qty: true },
    });
    return rows.map((r) => ({ ...r, qty: r.qty.toString() }));
  }

  async releaseReservation(tx: Tx, id: bigint, now: Date) {
    const { count } = await tx.stockReservation.updateMany({
      where: { id, status: 'ACTIVE' },
      data: {
        status: 'RELEASED',
        releaseReason: 'ORDER_CANCELLED',
        updatedAt: now,
      },
    });
    return count === 1;
  }

  async collectedUsd(tx: Tx, saleId: bigint) {
    const { _sum } = await tx.paymentPartial.aggregate({
      where: { saleId, payment: { status: 'VERIFIED' } },
      _sum: { amountAppliedUsd: true },
    });
    return _sum.amountAppliedUsd?.toString() ?? '0';
  }

  async receipt(tx: Tx, saleId: bigint) {
    const row = await tx.invoice.findFirst({
      where: { saleId, type: 'FC' },
      orderBy: { id: 'asc' },
      include: { invoiceLines: { orderBy: { id: 'asc' } } },
    });
    if (!row) return null;
    const { invoiceLines, ...invoice } = row;
    return {
      ...invoice,
      lines: invoiceLines.map((l) => ({
        productId: l.productId,
        qty: l.qty.toString(),
        unitPriceUsd: l.unitPriceUsd.toString(),
        subtotalUsd: l.subtotalUsd.toString(),
        taxAmountUsd: l.taxAmountUsd.toString(),
        totalUsd: l.totalUsd.toString(),
      })),
    };
  }

  creditNote(saleId: bigint, tx?: Tx) {
    return (tx ?? this.prisma).invoice.findFirst({
      where: { saleId, type: 'NC' },
      orderBy: { id: 'asc' },
    });
  }

  findInvoice(publicId: string, tx?: Tx) {
    return (tx ?? this.prisma).invoice.findUnique({ where: { publicId } });
  }

  async nextInvoiceSequence(tx: Tx): Promise<bigint> {
    const [row] = await tx.$queryRaw<
      { value: bigint }[]
    >`SELECT nextval('invoice_document_number_seq') AS value`;
    return row.value;
  }

  createCreditNote(tx: Tx, { lines, ...data }: NewCreditNote) {
    return tx.invoice.create({
      data: { ...data, type: 'NC', invoiceLines: { create: lines } },
    });
  }

  async annul(tx: Tx, id: bigint, data: SaleAnnulment) {
    const { count } = await tx.sale.updateMany({
      where: { id, status: 'CONFIRMED' },
      data: {
        ...data,
        status: 'CANCELLED',
        fulfillmentStatus: 'CANCELLED',
        balanceDueUsd: 0,
        updatedAt: data.cancelledAt,
      },
    });
    return count === 1;
  }

  async reduceCustomerBalance(tx: Tx, partnerId: bigint, amountUsd: string) {
    await tx.partner.update({
      where: { id: partnerId },
      data: { currentBalanceUsd: { decrement: amountUsd } },
    });
  }
}
