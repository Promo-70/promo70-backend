import type { Tx } from '../../common/transaction.js';
import {
  Prisma,
  type Invoice,
  type Sale,
} from '../../generated/prisma/client.js';
import type {
  ActiveReservation,
  CancelSaleRepository,
  InvoiceWithLines,
  NewCreditNote,
  SaleAnnulment,
  SaleClaim,
} from '../cancel-sale.repository.js';

type Reservation = ActiveReservation & { saleId: bigint; status: string };

/** In-memory sales, reservations, collected amounts and invoices for CancelSaleService tests. */
export class FakeCancelSaleRepository implements CancelSaleRepository {
  sales: Sale[] = [];
  reservations: Reservation[] = [];
  collected = new Map<bigint, string>();
  invoices: InvoiceWithLines[] = [];
  balances = new Map<bigint, Prisma.Decimal>();
  /** Warranty claims by sale (SC-02). */
  saleClaims = new Map<bigint, SaleClaim[]>();
  private seq = 0n;

  snapshot() {
    return {
      sales: this.sales.map((s) => ({ ...s })),
      reservations: this.reservations.map((r) => ({ ...r })),
      invoices: this.invoices.map((i) => ({ ...i })),
      balances: new Map(this.balances),
    };
  }

  restore(state: ReturnType<FakeCancelSaleRepository['snapshot']>) {
    Object.assign(this, state);
  }

  findByPublicId(publicId: string) {
    return Promise.resolve(
      this.sales.find((s) => s.publicId === publicId) ?? null,
    );
  }

  findById(_tx: Tx, id: bigint) {
    const sale = this.sales.find((s) => s.id === id);
    return Promise.resolve(sale ? { ...sale } : null);
  }

  lock() {
    return Promise.resolve();
  }

  activeReservations(_tx: Tx, saleId: bigint) {
    return Promise.resolve(
      this.reservations
        .filter((r) => r.saleId === saleId && r.status === 'ACTIVE')
        .map(({ saleId: _s, status: _st, ...r }) => r),
    );
  }

  releaseReservation(_tx: Tx, id: bigint) {
    const r = this.reservations.find((x) => x.id === id);
    if (!r || r.status !== 'ACTIVE') return Promise.resolve(false);
    r.status = 'RELEASED';
    return Promise.resolve(true);
  }

  collectedUsd(_tx: Tx, saleId: bigint) {
    return Promise.resolve(this.collected.get(saleId) ?? '0');
  }

  receipt(_tx: Tx, saleId: bigint) {
    return Promise.resolve(
      this.invoices.find((i) => i.saleId === saleId && i.type === 'FC') ?? null,
    );
  }

  creditNote(saleId: bigint) {
    return Promise.resolve(
      this.invoices.find(
        (i) =>
          i.saleId === saleId && i.type === 'NC' && i.warrantyClaimId == null,
      ) ?? null,
    );
  }

  claims(_tx: Tx, saleId: bigint) {
    return Promise.resolve(
      (this.saleClaims.get(saleId) ?? []).map((c) => ({ ...c })),
    );
  }

  warrantyCreditUsd(_tx: Tx, saleId: bigint) {
    return Promise.resolve(
      this.invoices
        .filter(
          (i) =>
            i.saleId === saleId && i.type === 'NC' && i.warrantyClaimId != null,
        )
        .reduce((sum, i) => sum.plus(i.totalUsd), new Prisma.Decimal(0))
        .toString(),
    );
  }

  findInvoice(publicId: string) {
    return Promise.resolve(
      this.invoices.find((i) => i.publicId === publicId) ?? null,
    );
  }

  nextInvoiceSequence() {
    return Promise.resolve(++this.seq);
  }

  createCreditNote(_tx: Tx, { lines, ...data }: NewCreditNote) {
    const invoice: InvoiceWithLines = {
      ...data,
      id: BigInt(this.invoices.length + 1),
      type: 'NC',
      purchaseId: null,
      warrantyClaimId: data.warrantyClaimId ?? null,
      rate: new Prisma.Decimal(data.rate),
      totalUsd: new Prisma.Decimal(data.totalUsd),
      totalVes: new Prisma.Decimal(data.totalVes),
      createdAt: new Date(),
      lines,
    };
    this.invoices.push(invoice);
    return Promise.resolve(invoice as Invoice);
  }

  annul(_tx: Tx, id: bigint, data: SaleAnnulment) {
    const sale = this.sales.find((s) => s.id === id);
    if (!sale || sale.status !== 'CONFIRMED') return Promise.resolve(false);
    Object.assign(sale, data, {
      status: 'CANCELLED',
      fulfillmentStatus: 'CANCELLED',
      balanceDueUsd: new Prisma.Decimal(0),
    });
    return Promise.resolve(true);
  }

  reduceSaleBalance(_tx: Tx, saleId: bigint, amountUsd: string) {
    const sale = this.sales.find((s) => s.id === saleId)!;
    sale.balanceDueUsd = new Prisma.Decimal(sale.balanceDueUsd).minus(
      amountUsd,
    );
    return Promise.resolve();
  }

  reduceCustomerBalance(_tx: Tx, partnerId: bigint, amountUsd: string) {
    this.balances.set(
      partnerId,
      (this.balances.get(partnerId) ?? new Prisma.Decimal(0)).minus(amountUsd),
    );
    return Promise.resolve();
  }
}
