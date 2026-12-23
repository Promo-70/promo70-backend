import type { Tx } from '../common/transaction.js';
import type {
  FulfillmentStatus,
  Payment,
  PaymentStatus,
  ReservationStatus,
  Sale,
} from '../generated/prisma/client.js';
import type { NewQuote } from '../sales/quotes.repository.js';
import type { Delivery } from './orders.rules.js';

export const ORDERS_REPOSITORY = Symbol('ORDERS_REPOSITORY');

export interface OrderLineRow {
  id: bigint;
  productId: bigint;
  qty: string;
}

export interface ReservationRow {
  id: bigint;
  saleLineId: bigint;
  productId: bigint;
  locationId: bigint;
  qty: string;
  status: ReservationStatus;
  expiresAt: Date;
}

export type OrderWithLines = Sale & {
  lines: OrderLineRow[];
  reservations: ReservationRow[];
};

/** A new order: the priced quotation data, confirmed, with its delivery. */
export type NewOrder = Omit<NewQuote, 'validUntil'> & Delivery;

export interface NewReservation {
  saleId: bigint;
  saleLineId: bigint;
  productId: bigint;
  locationId: bigint;
  qty: string;
  expiresAt: Date;
}

export interface PaymentMethodRow {
  id: bigint;
  currencyId: bigint;
  requiresReference: boolean;
  isActive: boolean;
  /** The method's currency is the base currency (USD). */
  inBaseCurrency: boolean;
}

export interface NewPayment {
  publicId: string;
  partnerId: bigint;
  paymentMethodId: bigint;
  currencyId: bigint;
  rateId: bigint;
  exchangeRateVes: string;
  amountOriginal: string;
  amountUsdEquivalent: string;
  referenceNumber: string | null;
  receiptImageUrl: string;
  paymentDate: Date;
  reportedBy: bigint;
  /** Order the payment is reported for, with the USD amount applied to it. */
  saleId: bigint;
  amountAppliedUsd: string;
}

export type PaymentWithSale = Payment & { saleIds: bigint[] };

export interface OrderFilter {
  customerId?: bigint | null;
}

export interface OrdersRepository {
  findByPublicId(publicId: string, tx?: Tx): Promise<OrderWithLines | null>;
  findById(tx: Tx, id: bigint): Promise<OrderWithLines | null>;
  /** Orders (status other than QUOTATION), newest first. */
  list(filter: OrderFilter, skip: number, take: number): Promise<Sale[]>;
  count(filter: OrderFilter): Promise<number>;
  nextSaleSequence(tx: Tx): Promise<bigint>;
  /** Creates the sale CONFIRMED with its lines. */
  create(tx: Tx, data: NewOrder, now: Date): Promise<OrderWithLines>;
  /** QUOTATION to CONFIRMED with its delivery, only while valid_until is after `now`. */
  confirmQuote(
    tx: Tx,
    id: bigint,
    data: Delivery & { channel: NewOrder['channel'] },
    now: Date,
  ): Promise<boolean>;
  /** Locks the sale until the transaction ends. */
  lock(tx: Tx, id: bigint): Promise<void>;
  addReservations(tx: Tx, rows: NewReservation[]): Promise<void>;
  /** ACTIVE to RELEASED with the reason; false when it was no longer active. */
  markReleased(
    tx: Tx,
    reservationId: bigint,
    reason: ReleaseReason,
    now: Date,
  ): Promise<boolean>;
  /** ACTIVE to CONSUMED by the outgoing move; false when it was no longer active. */
  markConsumed(
    tx: Tx,
    reservationId: bigint,
    moveId: bigint,
    now: Date,
  ): Promise<boolean>;
  /** Sales with ACTIVE reservations expired at `now` and no VERIFIED payment, oldest first. */
  expiredSaleIds(now: Date, limit: number): Promise<bigint[]>;
  hasVerifiedPayment(tx: Tx, saleId: bigint): Promise<boolean>;
  paymentMethod(id: bigint): Promise<PaymentMethodRow | null>;
  findPayment(publicId: string, tx?: Tx): Promise<PaymentWithSale | null>;
  /** Creates the payment REPORTED and its PaymentPartial on the order. */
  createPayment(tx: Tx, data: NewPayment): Promise<PaymentWithSale>;
  /** Reported payments of an order. */
  payments(saleId: bigint): Promise<Payment[]>;
  /** USD applied to the order by VERIFIED payments. */
  verifiedUsd(tx: Tx, saleId: bigint): Promise<string>;
  /**
   * Moves fulfillment_status from `from` with the fields given; false when another request changed
   * it first (the update requires the previous status).
   */
  setFulfillment(
    tx: Tx,
    id: bigint,
    from: FulfillmentStatus,
    data: FulfillmentChange,
  ): Promise<boolean>;
  /** Locks the payments applied to the order (FOR UPDATE) and returns their status. */
  lockPayments(
    tx: Tx,
    saleId: bigint,
  ): Promise<Array<{ id: bigint; status: PaymentStatus }>>;
  /** REPORTED payments of the order to REJECTED with the reason; returns how many changed. */
  rejectReportedPayments(
    tx: Tx,
    saleId: bigint,
    reason: string,
    now: Date,
  ): Promise<number>;
  /**
   * CONFIRMED + RECEIVED to CANCELLED (status and fulfillment) with who, why and when; false when
   * another request changed the order first.
   */
  cancel(tx: Tx, id: bigint, data: OrderCancellation): Promise<boolean>;
  /** Days of the order's payment term, or else the customer's; null without one. */
  termDays(tx: Tx, saleId: bigint): Promise<number | null>;
  /** Orders (CONFIRMED) in a fulfillment status, oldest first: the dispatch queue. */
  toDispatch(
    status: FulfillmentStatus,
    skip: number,
    take: number,
  ): Promise<Sale[]>;
  /** Products the customer bought on confirmed orders, active ones only, most recent first. */
  purchaseHistory(
    customerId: bigint,
    skip: number,
    take: number,
  ): Promise<PurchasedProduct[]>;
  /** A saved vehicle with what the vehicle search needs. */
  clientCar(publicId: string): Promise<ClientCarRow | null>;
  /** Active products among `ids` with their stock, in one query. */
  draftProducts(ids: bigint[]): Promise<DraftProduct[]>;
  /** Product cost (USD), for the outgoing moves. */
  productCosts(tx: Tx, ids: bigint[]): Promise<Map<bigint, string>>;
}

export interface FulfillmentChange {
  fulfillmentStatus: FulfillmentStatus;
  sentAt?: Date;
  sentBy?: bigint;
  deliveredAt?: Date;
  deliveredBy?: bigint;
  dueDate?: Date | null;
}

export interface PurchasedProduct {
  productId: bigint;
  internalSku: string;
  name: string;
  /** Orders that included it */
  timesPurchased: number;
  totalQty: string;
  lastQty: string;
  lastPurchasedAt: Date;
}

export interface ClientCarRow {
  partnerId: bigint;
  isActive: boolean;
  carId: bigint;
  brandId: bigint;
  modelId: bigint;
  yearFrom: number;
}

export interface DraftProduct {
  id: bigint;
  internalSku: string;
  name: string;
  qtyAvailable: string;
  qtyReserved: string;
}

export interface OrderCancellation {
  cancelledBy: bigint;
  cancelReason: string;
  cancelledAt: Date;
}

export type ReleaseReason = 'PAYMENT_REJECTED' | 'ORDER_CANCELLED' | 'EXPIRED';
