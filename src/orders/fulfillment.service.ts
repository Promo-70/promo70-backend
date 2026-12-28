import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import {
  Prisma,
  type FulfillmentStatus,
  type Sale,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  ORDERS_REPOSITORY,
  type FulfillmentChange,
  type OrdersRepository,
  type OrderWithLines,
} from './orders.repository.js';
import { canTransition, dueDate, receivedAt } from './orders.rules.js';
import { ReservationsService } from './reservations.service.js';

const STATUSES = ['RECEIVED', 'SENT', 'DELIVERED', 'CANCELLED'] as const;

/**
 * Fulfillment of orders (GC-07), with no routes or fleets: RECEIVED to SENT (date and user), SENT
 * to DELIVERED with the date the customer received it, and RECEIVED to DELIVERED for an order
 * picked up at the store. The order leaves stock when it is sent (or handed over at the store):
 * its reservation becomes the single stock-out. An order is not sent until its payments verified
 * cover the total, unless it is an authorized credit sale; a credit sale gets its due date from
 * the payment term when it is delivered.
 *
 * Every change requires the previous status in the update: a concurrent change answers CONFLICT
 * without overwriting, and repeating a change already done returns the order as it is.
 */
@Injectable()
export class FulfillmentService {
  constructor(
    @Inject(ORDERS_REPOSITORY) private readonly repo: OrdersRepository,
    private readonly reservations: ReservationsService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** Orders in a fulfillment status (RECEIVED by default), oldest first. */
  toDispatch(
    status: string | null | undefined,
    skip?: number | null,
    take?: number | null,
  ): Promise<Sale[]> {
    const value = (status ?? 'RECEIVED').trim().toUpperCase();
    if (!(STATUSES as readonly string[]).includes(value))
      throw validationError('status', 'INVALID');
    const p = page(skip, take);
    return this.repo.toDispatch(value as FulfillmentStatus, p.skip, p.take);
  }

  markSent(publicId: string, actor: AuditActor): Promise<Sale> {
    return this.change(publicId, 'SENT', actor, async (tx, order, now) => {
      await this.dispatch(tx, order, actor);
      return { fulfillmentStatus: 'SENT', sentAt: now, sentBy: actor.userId };
    });
  }

  markDelivered(
    publicId: string,
    at: Date | null | undefined,
    actor: AuditActor,
  ): Promise<Sale> {
    return this.change(publicId, 'DELIVERED', actor, async (tx, order, now) => {
      const received = receivedAt(at, order.sentAt, now);
      // Picked up at the store without being sent: it leaves stock now.
      if (order.fulfillmentStatus === 'RECEIVED')
        await this.dispatch(tx, order, actor);
      // The credit term runs from the confirmation, not the delivery (AF-01 RF-02): a due date set when
      // the sale was confirmed stays; one still missing is counted from the confirmation day.
      let due: Date | undefined;
      if (order.isCreditSale && !order.dueDate) {
        const days = await this.repo.termDays(tx, order.id);
        if (days != null) due = dueDate(order.confirmedAt ?? received, days);
      }
      return {
        fulfillmentStatus: 'DELIVERED',
        deliveredAt: received,
        deliveredBy: actor.userId,
        dueDate: order.isCreditSale ? (due ?? order.dueDate ?? null) : null,
      };
    });
  }

  private async change(
    publicId: string,
    to: FulfillmentStatus,
    actor: AuditActor,
    apply: (
      tx: Tx,
      order: OrderWithLines,
      now: Date,
    ) => Promise<FulfillmentChange>,
  ): Promise<Sale> {
    const found = await this.repo.findByPublicId(publicId);
    if (!found || found.status === 'QUOTATION') throw notFoundError();
    return this.transactions.run(async (tx) => {
      await this.repo.lock(tx, found.id);
      const order = (await this.repo.findById(tx, found.id))!;
      if (order.fulfillmentStatus === to) return order;
      if (
        order.status !== 'CONFIRMED' ||
        !canTransition(order.fulfillmentStatus, to, order.deliveryType)
      )
        throw invalidTransition(order.fulfillmentStatus, to);
      const now = new Date();
      const data = await apply(tx, order, now);
      if (
        !(await this.repo.setFulfillment(
          tx,
          order.id,
          order.fulfillmentStatus,
          data,
        ))
      )
        throw invalidTransition(order.fulfillmentStatus, to);
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'Sale',
          entityPublicId: order.publicId,
          oldValues: { fulfillmentStatus: order.fulfillmentStatus },
          newValues: data,
        },
        tx,
      );
      return (await this.repo.findById(tx, order.id))!;
    });
  }

  /**
   * Checks the payment and takes the order out of stock: its ACTIVE reservations become the single
   * OUTGOING_SALE. An order whose reservation was released (expired or rejected) cannot leave.
   */
  private async dispatch(tx: Tx, order: OrderWithLines, actor: AuditActor) {
    if (!order.isCreditSale) {
      const verified = new Prisma.Decimal(
        await this.repo.verifiedUsd(tx, order.id),
      );
      if (verified.lt(order.totalUsd.toString()))
        throw conflictError('status', t('errors.orders.paymentNotVerified'));
    }
    if (order.reservations.some((r) => r.status === 'ACTIVE'))
      await this.reservations.consume(tx, order.id, actor);
    else if (!order.reservations.some((r) => r.status === 'CONSUMED'))
      throw conflictError('status', t('errors.orders.reservationReleased'));
  }
}

function invalidTransition(from: FulfillmentStatus, to: FulfillmentStatus) {
  const error = conflictError(
    'fulfillmentStatus',
    t('errors.orders.invalidTransition', { args: { from, to } }),
  );
  Object.assign(error.extensions.details as object, { from, to });
  return error;
}
