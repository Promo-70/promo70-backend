import type { Tx } from '../../common/transaction.js';
import {
  Prisma,
  type FulfillmentStatus,
  type Payment,
} from '../../generated/prisma/client.js';
import type {
  ClientCarRow,
  DraftProduct,
  FulfillmentChange,
  NewOrder,
  PurchasedProduct,
  NewPayment,
  NewReservation,
  OrderCancellation,
  OrderFilter,
  OrdersRepository,
  OrderWithLines,
  PaymentMethodRow,
  PaymentWithSale,
  ReleaseReason,
  ReservationRow,
} from '../orders.repository.js';
import type { Delivery } from '../orders.rules.js';

type StoredSale = Omit<OrderWithLines, 'reservations'>;

/** In-memory orders, reservations and payments for OrdersService and ReservationsService tests. */
export class FakeOrdersRepository implements OrdersRepository {
  sales: StoredSale[] = [];
  reservations: Array<
    ReservationRow & {
      saleId: bigint;
      releaseReason: string | null;
      consumedMoveId: bigint | null;
    }
  > = [];
  paid: PaymentWithSale[] = [];
  methods = new Map<bigint, PaymentMethodRow>([
    [
      1n,
      {
        id: 1n,
        currencyId: 1n,
        requiresReference: true,
        isActive: true,
        inBaseCurrency: true,
      },
    ],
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
  costs = new Map<bigint, string>();
  /** Payment term days by customer (partner) id. */
  terms = new Map<bigint, number | null>();
  private seq = 0n;
  private ids = 0n;

  /** Copy of the state, to roll back a failed transaction. */
  snapshot() {
    // Decimal and Date values are never mutated, so copying the rows is enough.
    return {
      sales: this.sales.map((s) => ({
        ...s,
        lines: s.lines.map((l) => ({ ...l })),
      })),
      reservations: this.reservations.map((r) => ({ ...r })),
      paid: this.paid.map((p) => ({ ...p })),
      seq: this.seq,
      ids: this.ids,
    };
  }

  restore(state: ReturnType<FakeOrdersRepository['snapshot']>) {
    Object.assign(this, state);
  }

  /** Adds a quotation as GC-04 leaves it. */
  addQuote(
    sale: Partial<StoredSale> & {
      publicId: string;
      customerId: bigint;
      lines: StoredSale['lines'];
    },
  ) {
    const row = {
      id: ++this.ids,
      orderNumber: `V-${String(++this.seq).padStart(6, '0')}`,
      status: 'QUOTATION',
      channel: 'WEB',
      totalUsd: new Prisma.Decimal('25'),
      validUntil: new Date(Date.now() + 86_400_000),
      confirmedAt: null,
      deliveryType: 'PICKUP',
      deliveryAddress: null,
      authorizedReceiver: null,
      fulfillmentStatus: 'RECEIVED',
      ...sale,
    } as unknown as StoredSale;
    this.sales.push(row);
    return row;
  }

  private view(sale: StoredSale | undefined): OrderWithLines | null {
    if (!sale) return null;
    return {
      ...sale,
      lines: sale.lines.map((l) => ({ ...l })),
      reservations: this.reservations
        .filter((r) => r.saleId === sale.id)
        .map(({ saleId: _s, releaseReason: _r, consumedMoveId: _c, ...r }) => ({
          ...r,
        })),
    };
  }

  findByPublicId(publicId: string) {
    return Promise.resolve(
      this.view(this.sales.find((s) => s.publicId === publicId)),
    );
  }

  findById(_tx: Tx, id: bigint) {
    return Promise.resolve(this.view(this.sales.find((s) => s.id === id)));
  }

  list(filter: OrderFilter) {
    return Promise.resolve(
      this.sales.filter(
        (s) =>
          s.status !== 'QUOTATION' &&
          (filter.customerId == null || s.customerId === filter.customerId),
      ),
    );
  }

  count(filter: OrderFilter) {
    return this.list(filter).then((l) => l.length);
  }

  nextSaleSequence() {
    return Promise.resolve(++this.seq);
  }

  create(_tx: Tx, { lines, ...data }: NewOrder, now: Date) {
    const id = ++this.ids;
    const sale = {
      ...data,
      id,
      status: 'CONFIRMED',
      fulfillmentStatus: 'RECEIVED',
      confirmedAt: now,
      validUntil: null,
      exchangeRateVes: new Prisma.Decimal(data.exchangeRateVes),
      totalUsd: new Prisma.Decimal(data.totalUsd),
      totalVes: new Prisma.Decimal(data.totalVes),
      lines: lines.map((l, i) => ({
        id: id * 10n + BigInt(i),
        productId: l.productId,
        qty: l.qty,
      })),
    } as unknown as StoredSale;
    this.sales.push(sale);
    return Promise.resolve(this.view(sale)!);
  }

  confirmQuote(
    _tx: Tx,
    id: bigint,
    data: Delivery & { channel: NewOrder['channel'] },
    now: Date,
  ) {
    const sale = this.sales.find((s) => s.id === id);
    if (!sale || sale.status !== 'QUOTATION' || !(sale.validUntil! > now))
      return Promise.resolve(false);
    Object.assign(sale, { ...data, status: 'CONFIRMED', confirmedAt: now });
    return Promise.resolve(true);
  }

  lock() {
    return Promise.resolve();
  }

  addReservations(_tx: Tx, rows: NewReservation[]) {
    for (const row of rows)
      this.reservations.push({
        ...row,
        id: ++this.ids,
        status: 'ACTIVE',
        releaseReason: null,
        consumedMoveId: null,
      });
    return Promise.resolve();
  }

  markReleased(_tx: Tx, id: bigint, reason: ReleaseReason) {
    const r = this.reservations.find((x) => x.id === id);
    if (!r || r.status !== 'ACTIVE') return Promise.resolve(false);
    Object.assign(r, { status: 'RELEASED', releaseReason: reason });
    return Promise.resolve(true);
  }

  markConsumed(_tx: Tx, id: bigint, moveId: bigint) {
    const r = this.reservations.find((x) => x.id === id);
    if (!r || r.status !== 'ACTIVE') return Promise.resolve(false);
    Object.assign(r, { status: 'CONSUMED', consumedMoveId: moveId });
    return Promise.resolve(true);
  }

  expiredSaleIds(now: Date, limit: number) {
    const ids = new Set(
      this.reservations
        .filter(
          (r) =>
            r.status === 'ACTIVE' &&
            r.expiresAt <= now &&
            !this.verified(r.saleId),
        )
        .map((r) => r.saleId),
    );
    return Promise.resolve([...ids].slice(0, limit));
  }

  lockPayments(_tx: Tx, saleId: bigint) {
    return Promise.resolve(
      this.paid
        .filter((p) => p.saleIds.includes(saleId))
        .map((p) => ({ id: p.id, status: p.status })),
    );
  }

  rejectReportedPayments(_tx: Tx, saleId: bigint, reason: string) {
    let changed = 0;
    for (const p of this.paid)
      if (p.status === 'REPORTED' && p.saleIds.includes(saleId)) {
        Object.assign(p, { status: 'REJECTED', rejectionReason: reason });
        changed++;
      }
    return Promise.resolve(changed);
  }

  cancel(_tx: Tx, id: bigint, data: OrderCancellation) {
    const sale = this.sales.find((x) => x.id === id);
    if (
      !sale ||
      sale.status !== 'CONFIRMED' ||
      sale.fulfillmentStatus !== 'RECEIVED'
    )
      return Promise.resolve(false);
    Object.assign(sale, data, {
      status: 'CANCELLED',
      fulfillmentStatus: 'CANCELLED',
    });
    return Promise.resolve(true);
  }

  hasVerifiedPayment(_tx: Tx, saleId: bigint) {
    return Promise.resolve(this.verified(saleId));
  }

  private verified(saleId: bigint) {
    return this.paid.some(
      (p) => p.status === 'VERIFIED' && p.saleIds.includes(saleId),
    );
  }

  paymentMethod(id: bigint) {
    return Promise.resolve(this.methods.get(id) ?? null);
  }

  findPayment(publicId: string) {
    const found = this.paid.find((p) => p.publicId === publicId);
    return Promise.resolve(found ? { ...found } : null);
  }

  createPayment(_tx: Tx, { saleId, amountAppliedUsd, ...data }: NewPayment) {
    const payment = {
      ...data,
      id: ++this.ids,
      status: 'REPORTED',
      amountOriginal: new Prisma.Decimal(data.amountOriginal),
      amountUsdEquivalent: new Prisma.Decimal(data.amountUsdEquivalent),
      exchangeRateVes: new Prisma.Decimal(data.exchangeRateVes),
      saleIds: [saleId],
      applied: amountAppliedUsd,
    } as unknown as PaymentWithSale;
    this.paid.push(payment);
    return Promise.resolve({ ...payment });
  }

  payments(saleId: bigint): Promise<Payment[]> {
    return Promise.resolve(this.paid.filter((p) => p.saleIds.includes(saleId)));
  }

  history: Array<PurchasedProduct & { customerId: bigint }> = [];
  cars = new Map<string, ClientCarRow>();
  products: Array<DraftProduct & { isActive: boolean }> = [];

  purchaseHistory(customerId: bigint, skip: number, take: number) {
    return Promise.resolve(
      this.history
        .filter((h) => h.customerId === customerId)
        .map(({ customerId: _c, ...h }) => h)
        .slice(skip, skip + take),
    );
  }

  clientCar(publicId: string) {
    return Promise.resolve(this.cars.get(publicId) ?? null);
  }

  draftProducts(ids: bigint[]) {
    return Promise.resolve(
      this.products
        .filter((p) => p.isActive && ids.includes(p.id))
        .map(({ isActive: _a, ...p }) => p),
    );
  }

  verifiedUsd(_tx: Tx, saleId: bigint) {
    return Promise.resolve(
      this.paid
        .filter((p) => p.status === 'VERIFIED' && p.saleIds.includes(saleId))
        .reduce(
          (sum, p) =>
            sum.plus((p as unknown as { applied: string }).applied ?? '0'),
          new Prisma.Decimal(0),
        )
        .toString(),
    );
  }

  setFulfillment(
    _tx: Tx,
    id: bigint,
    from: FulfillmentStatus,
    data: FulfillmentChange,
  ) {
    const sale = this.sales.find((s) => s.id === id);
    if (!sale || sale.status !== 'CONFIRMED' || sale.fulfillmentStatus !== from)
      return Promise.resolve(false);
    Object.assign(sale, data);
    return Promise.resolve(true);
  }

  termDays(_tx: Tx, saleId: bigint) {
    const sale = this.sales.find((s) => s.id === saleId);
    return Promise.resolve(
      sale ? (this.terms.get(sale.customerId) ?? null) : null,
    );
  }

  toDispatch(status: FulfillmentStatus, skip: number, take: number) {
    return Promise.resolve(
      this.sales
        .filter(
          (s) => s.status === 'CONFIRMED' && s.fulfillmentStatus === status,
        )
        .slice(skip, skip + take),
    );
  }

  productCosts(_tx: Tx, ids: bigint[]) {
    return Promise.resolve(
      new Map(ids.map((id) => [id, this.costs.get(id) ?? '1.00'])),
    );
  }
}
