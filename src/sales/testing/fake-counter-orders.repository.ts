import type { Tx } from '../../common/transaction.js';
import {
  Prisma,
  type Invoice,
  type Payment,
  type Sale,
  type SaleStatus,
} from '../../generated/prisma/client.js';
import type {
  CounterConfirmation,
  CounterOrder,
  CounterOrdersRepository,
  CounterPayment,
  CounterPaymentMethod,
  NewCounterOrder,
  NewCounterPayment,
  NewInvoice,
  PosSessionRow,
} from '../counter-orders.repository.js';

type StoredPayment = CounterPayment & { applied: string };
type StoredInvoice = Invoice & { lines: NewInvoice['lines'] };

/** In-memory counter sales, payments and receipts for CounterOrdersService tests. */
export class FakeCounterOrdersRepository implements CounterOrdersRepository {
  sales: CounterOrder[] = [];
  paid: StoredPayment[] = [];
  invoiceRows: StoredInvoice[] = [];
  sessions = new Map<bigint, PosSessionRow>([
    [1n, { id: 1n, status: 'OPEN', warehouseId: 1n }],
    [2n, { id: 2n, status: 'CLOSED_MATCHED', warehouseId: 1n }],
  ]);
  methods = new Map<bigint, CounterPaymentMethod>([
    // Cash in dollars
    [
      1n,
      {
        id: 1n,
        currencyId: 1n,
        requiresReference: false,
        isActive: true,
        inBaseCurrency: true,
      },
    ],
    // Pago móvil in bolívares: needs the reference
    [
      2n,
      {
        id: 2n,
        currencyId: 2n,
        requiresReference: true,
        isActive: true,
        inBaseCurrency: false,
      },
    ],
    [
      3n,
      {
        id: 3n,
        currencyId: 1n,
        requiresReference: false,
        isActive: false,
        inBaseCurrency: true,
      },
    ],
  ]);
  private ids = 0n;
  private saleSeq = 0n;
  private invoiceSeq = 0n;

  snapshot() {
    return {
      sales: this.sales.map((s) => ({
        ...s,
        lines: s.lines.map((l) => ({ ...l })),
      })),
      paid: this.paid.map((p) => ({ ...p })),
      invoiceRows: [...this.invoiceRows],
    };
  }

  restore(state: ReturnType<FakeCounterOrdersRepository['snapshot']>) {
    Object.assign(this, state);
  }

  private view(sale: CounterOrder | undefined): CounterOrder | null {
    return sale ? { ...sale, lines: sale.lines.map((l) => ({ ...l })) } : null;
  }

  findByPublicId(publicId: string) {
    return Promise.resolve(
      this.view(this.sales.find((s) => s.publicId === publicId)),
    );
  }

  findById(_tx: Tx, id: bigint) {
    return Promise.resolve(this.view(this.sales.find((s) => s.id === id)));
  }

  lock() {
    return Promise.resolve();
  }

  list(status: SaleStatus | null, skip: number, take: number) {
    return Promise.resolve(
      this.sales
        .filter(
          (s) => s.posSessionId != null && (!status || s.status === status),
        )
        .slice(skip, skip + take) as Sale[],
    );
  }

  posSession(id: bigint) {
    const session = this.sessions.get(id);
    return Promise.resolve(session ? { ...session } : null);
  }

  nextSaleSequence() {
    return Promise.resolve(++this.saleSeq);
  }

  nextInvoiceSequence() {
    return Promise.resolve(++this.invoiceSeq);
  }

  create(_tx: Tx, { lines, ...data }: NewCounterOrder) {
    const id = ++this.ids;
    const sale = {
      ...data,
      id,
      channel: 'COUNTER',
      status: 'QUOTATION',
      fulfillmentStatus: 'RECEIVED',
      validUntil: null,
      confirmedAt: null,
      deliveredAt: null,
      deliveredBy: null,
      exchangeRateVes: new Prisma.Decimal(data.exchangeRateVes),
      subtotalUsd: new Prisma.Decimal(data.subtotalUsd),
      taxTotalUsd: new Prisma.Decimal(data.taxTotalUsd),
      taxTotalVes: new Prisma.Decimal(data.taxTotalVes),
      totalUsd: new Prisma.Decimal(data.totalUsd),
      totalVes: new Prisma.Decimal(data.totalVes),
      lines: lines.map((l, i) => ({
        id: id * 10n + BigInt(i),
        productId: l.productId,
        qty: l.qty,
        unitPriceUsd: l.unitPriceUsd,
        subtotalUsd: l.subtotalUsd,
        taxId: l.taxId,
        taxAmountUsd: l.taxAmountUsd,
      })),
    } as unknown as CounterOrder;
    this.sales.push(sale);
    return Promise.resolve(this.view(sale)!);
  }

  paymentMethod(id: bigint) {
    return Promise.resolve(this.methods.get(id) ?? null);
  }

  findPayment(publicId: string) {
    const found = this.paid.find((p) => p.publicId === publicId);
    return Promise.resolve(found ? { ...found } : null);
  }

  createPayment(
    _tx: Tx,
    { saleId, amountAppliedUsd, cashierId, ...data }: NewCounterPayment,
  ) {
    const payment = {
      ...data,
      id: ++this.ids,
      status: 'VERIFIED',
      reportedBy: cashierId,
      verifiedBy: cashierId,
      verifiedAt: data.paymentDate,
      amountOriginal: new Prisma.Decimal(data.amountOriginal),
      amountUsdEquivalent: new Prisma.Decimal(data.amountUsdEquivalent),
      exchangeRateVes: new Prisma.Decimal(data.exchangeRateVes),
      saleIds: [saleId],
      applied: amountAppliedUsd,
    } as unknown as StoredPayment;
    this.paid.push(payment);
    return Promise.resolve({ ...payment });
  }

  appliedUsd(_tx: Tx, saleId: bigint) {
    return Promise.resolve(
      this.paid
        .filter((p) => p.status === 'VERIFIED' && p.saleIds.includes(saleId))
        .map((p) => p.applied),
    );
  }

  payments(saleId: bigint): Promise<Payment[]> {
    return Promise.resolve(
      this.paid.filter((p) => p.saleIds.includes(saleId)) as Payment[],
    );
  }

  confirm(_tx: Tx, id: bigint, data: CounterConfirmation) {
    const sale = this.sales.find((s) => s.id === id);
    if (!sale || sale.status !== 'QUOTATION') return Promise.resolve(false);
    Object.assign(sale, {
      status: 'CONFIRMED',
      confirmedAt: data.confirmedAt,
      fulfillmentStatus: 'DELIVERED',
      deliveredAt: data.confirmedAt,
      deliveredBy: data.deliveredBy,
    });
    return Promise.resolve(true);
  }

  createInvoice(_tx: Tx, data: NewInvoice) {
    const invoice = {
      ...data,
      id: ++this.ids,
      type: 'FC',
    } as unknown as StoredInvoice;
    this.invoiceRows.push(invoice);
    return Promise.resolve(invoice as Invoice);
  }

  invoices(saleId: bigint) {
    return Promise.resolve(
      this.invoiceRows.filter((i) => i.saleId === saleId) as Invoice[],
    );
  }
}
