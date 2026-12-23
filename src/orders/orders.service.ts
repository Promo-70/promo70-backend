import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { AUDIT_RECORDER, type AuditRecorder } from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type Payment, type Sale } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { RateService } from '../pricing/rate.service.js';
import {
  expiredError,
  QuotesService,
  type QuoteCaller,
} from '../sales/quotes.service.js';
import {
  isExpired,
  quoteLines,
  saleNumber,
  type QuoteLineInput,
} from '../sales/sales.rules.js';
import {
  ORDERS_REPOSITORY,
  type NewOrder,
  type OrdersRepository,
  type OrderWithLines,
  type PaymentWithSale,
} from './orders.repository.js';
import {
  delivery,
  orderChannel,
  paymentFields,
  usdEquivalent,
  type DeliveryInput,
  type PaymentInput,
} from './orders.rules.js';
import { ReservationsService } from './reservations.service.js';

export const ORDER_READ = 'orders.order.read';

export interface PlaceOrderInput extends DeliveryInput {
  /** UUIDv7 made by the client; the idempotency key of an order from lines. */
  publicId?: string | null;
  /** Quotation in force to turn into the order; the order keeps its publicId, number, prices and rate. */
  quotePublicId?: string | null;
  channel?: string | null;
  lines?: QuoteLineInput[] | null;
}

/**
 * Online orders (GC-05). An order is a CONFIRMED sale (fulfillment RECEIVED) with prices and rate
 * frozen when it is placed and its units reserved in the same transaction. A reported payment
 * (REPORTED) does not mark it paid: finance verifies or rejects it (AF-03). There is no separate
 * "awaiting payment" status: it is read from the order's payments.
 */
@Injectable()
export class OrdersService {
  constructor(
    @Inject(ORDERS_REPOSITORY) private readonly repo: OrdersRepository,
    private readonly quotes: QuotesService,
    private readonly reservations: ReservationsService,
    private readonly rates: RateService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  mine(caller: QuoteCaller, skip?: number | null, take?: number | null) {
    if (caller.partnerId == null) return Promise.resolve([]);
    const p = page(skip, take);
    return this.repo.list({ customerId: caller.partnerId }, p.skip, p.take);
  }

  list(
    customerId: bigint | null | undefined,
    skip?: number | null,
    take?: number | null,
  ) {
    const p = page(skip, take);
    return this.repo.list({ customerId }, p.skip, p.take);
  }

  count(customerId: bigint | null | undefined) {
    return this.repo.count({ customerId });
  }

  /** An order the caller may see: their own, or any with orders.order.read. Others are NOT_FOUND. */
  async find(publicId: string, caller: QuoteCaller): Promise<Sale> {
    const order = await this.repo.findByPublicId(publicId);
    if (
      !order ||
      order.status === 'QUOTATION' ||
      !(order.customerId === caller.partnerId || caller.can(ORDER_READ))
    )
      throw notFoundError();
    return order;
  }

  /** Payments reported for an order the caller may see. */
  async payments(publicId: string, caller: QuoteCaller): Promise<Payment[]> {
    const order = await this.find(publicId, caller);
    return this.repo.payments(order.id);
  }

  /**
   * Places an order from lines (priced now with the customer's list and the official rate) or from
   * a quotation in force (its frozen prices and rate). Delivery needs address and authorized
   * receiver. The units are reserved in the same transaction; a line without enough sellable stock
   * fails with CONFLICT on `lines.<i>.qty` and nothing is kept. A retry returns the same order.
   */
  async place(input: PlaceOrderInput, caller: QuoteCaller): Promise<Sale> {
    const shipping = delivery(input);
    if (input.quotePublicId)
      return this.fromQuote(input.quotePublicId, shipping, caller);

    if (!input.publicId) throw validationError('publicId', 'REQUIRED');
    const publicId = input.publicId;
    const customerId = caller.partnerId;
    if (customerId == null)
      throw conflictError('customerId', t('errors.sales.noPartner'));
    const channel = orderChannel(input.channel);
    const lines = quoteLines(input.lines);
    const now = new Date();
    const draft = await this.quotes.draft(customerId, lines, now);

    return this.transactions.run((tx) =>
      idempotent(publicId, {
        find: () => this.repo.findByPublicId(publicId, tx),
        same: (existing) =>
          existing.status !== 'QUOTATION' &&
          existing.customerId === customerId &&
          sameLines(existing, lines),
        create: async () => {
          const data: NewOrder = {
            ...draft.sale,
            ...shipping,
            publicId,
            orderNumber: saleNumber(await this.repo.nextSaleSequence(tx)),
            sellerId: null,
            channel,
          };
          const order = await this.repo.create(tx, data, now);
          const reservedUntil = await this.reservations.reserve(tx, order, now);
          await this.audit.record(
            caller.actor,
            {
              action: 'CREATE',
              entityName: 'Sale',
              entityPublicId: order.publicId,
              newValues: { ...data, status: 'CONFIRMED', reservedUntil },
            },
            tx,
          );
          return (await this.repo.findById(tx, order.id))!;
        },
      }),
    );
  }

  /**
   * A quotation in force becomes the order with its prices and rate unchanged, and its units are
   * reserved. A retry after it was converted returns the order. Expired: CONFLICT on validUntil with
   * `requote: true`.
   */
  private async fromQuote(
    quotePublicId: string,
    shipping: ReturnType<typeof delivery>,
    caller: QuoteCaller,
  ): Promise<Sale> {
    const quote = await this.repo.findByPublicId(quotePublicId);
    if (!quote || !this.quotes.mayConvert(quote, caller)) throw notFoundError();
    return this.transactions.run(async (tx) => {
      await this.repo.lock(tx, quote.id);
      const current = (await this.repo.findById(tx, quote.id))!;
      if (current.status === 'CONFIRMED' && current.reservations.length)
        return current;
      if (current.status !== 'QUOTATION')
        throw conflictError('status', t('errors.sales.notQuotation'));
      const now = new Date();
      if (isExpired(current.validUntil, now)) throw expiredError(current);
      if (
        !(await this.repo.confirmQuote(
          tx,
          current.id,
          { ...shipping, channel: current.channel },
          now,
        ))
      )
        throw expiredError(current);
      const order = (await this.repo.findById(tx, current.id))!;
      const reservedUntil = await this.reservations.reserve(tx, order, now);
      await this.audit.record(
        caller.actor,
        {
          action: 'UPDATE',
          entityName: 'Sale',
          entityPublicId: order.publicId,
          oldValues: { status: current.status },
          newValues: {
            status: order.status,
            confirmedAt: order.confirmedAt,
            ...shipping,
            reservedUntil,
          },
          reason: 'convertQuoteToOrder',
        },
        tx,
      );
      return (await this.repo.findById(tx, current.id))!;
    });
  }

  /**
   * The customer reports a payment of their order with its receipt: a Payment REPORTED applied to
   * the order, with the official rate and the USD equivalent computed here. The order is not paid
   * until finance verifies it. A retry with the same publicId returns the same payment.
   */
  async reportPayment(
    input: PaymentInput,
    caller: QuoteCaller,
  ): Promise<PaymentWithSale> {
    if (input.paymentMethodId == null)
      throw validationError('paymentMethodId', 'REQUIRED');
    const method = await this.repo.paymentMethod(input.paymentMethodId);
    if (!method || !method.isActive)
      throw validationError('paymentMethodId', 'INVALID');
    const fields = paymentFields(input, method.requiresReference);

    const order = await this.repo.findByPublicId(fields.orderPublicId);
    if (
      !order ||
      order.status === 'QUOTATION' ||
      order.customerId !== caller.partnerId
    )
      throw notFoundError();
    if (order.status !== 'CONFIRMED')
      throw conflictError('orderPublicId', t('errors.orders.notOpen'));
    if (!order.reservations.some((r) => r.status !== 'RELEASED'))
      throw conflictError(
        'orderPublicId',
        t('errors.orders.reservationReleased'),
      );

    const rate = await this.rates.current();
    if (!rate)
      throw new GraphQLError(t('errors.sales.noRate'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
      });
    const rateValue = new Prisma.Decimal(rate.rateValue.toString());
    const usd = usdEquivalent(
      fields.amountOriginal,
      method.inBaseCurrency,
      rateValue,
    );
    const applied = Prisma.Decimal.min(usd, order.totalUsd.toString());

    return this.transactions.run((tx) =>
      idempotent(fields.publicId, {
        find: () => this.repo.findPayment(fields.publicId, tx),
        same: (existing) =>
          existing.saleIds.includes(order.id) &&
          existing.paymentMethodId === method.id &&
          new Prisma.Decimal(existing.amountOriginal.toString()).equals(
            fields.amountOriginal,
          ),
        create: async () => {
          const payment = await this.repo.createPayment(tx, {
            publicId: fields.publicId,
            partnerId: order.customerId,
            paymentMethodId: method.id,
            currencyId: method.currencyId,
            rateId: rate.id,
            exchangeRateVes: rateValue.toFixed(6),
            amountOriginal: fields.amountOriginal.toFixed(2),
            amountUsdEquivalent: usd.toFixed(2),
            referenceNumber: fields.referenceNumber,
            receiptImageUrl: fields.receiptImageUrl,
            paymentDate: new Date(),
            reportedBy: caller.actor.userId,
            saleId: order.id,
            amountAppliedUsd: applied.toFixed(2),
          });
          await this.audit.record(
            caller.actor,
            {
              action: 'CREATE',
              entityName: 'Payment',
              entityPublicId: payment.publicId,
              newValues: {
                orderPublicId: order.publicId,
                status: payment.status,
                amountOriginal: fields.amountOriginal.toFixed(2),
                amountUsdEquivalent: usd.toFixed(2),
                referenceNumber: fields.referenceNumber,
                receiptImageUrl: fields.receiptImageUrl,
              },
            },
            tx,
          );
          return payment;
        },
      }),
    );
  }
}

/** Same products and quantities, in any order. */
function sameLines(
  existing: OrderWithLines,
  lines: ReturnType<typeof quoteLines>,
): boolean {
  return (
    existing.lines.length === lines.length &&
    lines.every((l) =>
      existing.lines.some(
        (e) =>
          e.productId === l.productId &&
          new Prisma.Decimal(e.qty).equals(l.qty),
      ),
    )
  );
}
