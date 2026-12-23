import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
import type { Sale } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import type { QuoteCaller } from '../sales/quotes.service.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import {
  ORDERS_REPOSITORY,
  type OrdersRepository,
} from './orders.repository.js';
import { canCancel, cancelReason } from './orders.rules.js';
import { ReservationsService } from './reservations.service.js';

/** Reason kept on an order the customer cancels (shown back to them in myOrder). */
export const CUSTOMER_CANCEL_REASON = 'Cancelado por el cliente';
/** Reason kept on a reported payment rejected because its order was cancelled (no accounting effect). */
export const PAYMENT_CANCEL_REASON = 'Pedido cancelado';

/**
 * Order cancellation (GC-09). The customer cancels their own order while no payment is verified;
 * the business cancels any order with a reason. In one transaction: the order becomes CANCELLED,
 * its reservations are released (ORDER_CANCELLED) and its REPORTED payments are REJECTED. The
 * payments are locked first, so a verification running at the same time either wins (the
 * cancellation answers CONFLICT) or waits and finds nothing to verify. Repeating it returns the
 * cancelled order.
 */
@Injectable()
export class CancellationService {
  constructor(
    @Inject(ORDERS_REPOSITORY) private readonly repo: OrdersRepository,
    private readonly reservations: ReservationsService,
    private readonly parameters: SystemParameterService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** The customer cancels their own order; someone else's answers NOT_FOUND. */
  async byCustomer(publicId: string, caller: QuoteCaller): Promise<Sale> {
    const found = await this.repo.findByPublicId(publicId);
    if (
      !found ||
      found.status === 'QUOTATION' ||
      caller.partnerId == null ||
      found.customerId !== caller.partnerId
    )
      throw notFoundError();
    return this.cancel(found.id, CUSTOMER_CANCEL_REASON, caller.actor, true);
  }

  /** The business cancels an order with a reason (orders.order.cancel). */
  async byBusiness(
    publicId: string,
    reason: string | null | undefined,
    actor: AuditActor,
  ): Promise<Sale> {
    const why = cancelReason(reason);
    const found = await this.repo.findByPublicId(publicId);
    if (!found || found.status === 'QUOTATION') throw notFoundError();
    return this.cancel(found.id, why, actor, false);
  }

  private async cancel(
    id: bigint,
    reason: string,
    actor: AuditActor,
    byCustomer: boolean,
  ): Promise<Sale> {
    const contact = byCustomer ? await this.contact() : '';
    return this.transactions.run(async (tx) => {
      await this.repo.lock(tx, id);
      const order = (await this.repo.findById(tx, id))!;
      const payments = await this.repo.lockPayments(tx, id);
      switch (
        canCancel(
          order,
          payments.map((p) => p.status),
        )
      ) {
        case 'ALREADY_CANCELLED':
          return order;
        case 'NOT_CANCELLABLE':
          throw notCancellable(order.fulfillmentStatus);
        case 'PAYMENT_VERIFIED':
          throw byCustomer
            ? conflictError(
                'publicId',
                t('errors.orders.paymentVerifiedRequestVoid', { args: { contact } }),
              )
            : conflictError('publicId', t('errors.orders.paymentVerified'));
      }
      const now = new Date();
      if (
        !(await this.repo.cancel(tx, id, {
          cancelledBy: actor.userId,
          cancelReason: reason,
          cancelledAt: now,
        }))
      )
        throw notCancellable(order.fulfillmentStatus);
      const released = await this.reservations.release(
        tx,
        id,
        'ORDER_CANCELLED',
        actor,
      );
      const rejected = await this.repo.rejectReportedPayments(
        tx,
        id,
        PAYMENT_CANCEL_REASON,
        now,
      );
      await this.audit.record(
        actor,
        {
          action: 'CANCEL',
          entityName: 'Sale',
          entityPublicId: order.publicId,
          oldValues: {
            status: order.status,
            fulfillmentStatus: order.fulfillmentStatus,
          },
          newValues: {
            status: 'CANCELLED',
            fulfillmentStatus: 'CANCELLED',
            cancelledBy: byCustomer ? 'CUSTOMER' : 'BUSINESS',
            releasedReservations: released,
            rejectedPayments: rejected,
          },
          reason,
        },
        tx,
      );
      return (await this.repo.findById(tx, id))!;
    });
  }

  /** " Contacto: phone, email." from BUSINESS_CONTACT_INFO, or empty when it is not set. */
  private async contact(): Promise<string> {
    try {
      const info = await this.parameters.get('BUSINESS_CONTACT_INFO');
      const parts = [info.phone, info.email].filter(Boolean).join(', ');
      return parts ? ` ${t('errors.orders.contact', { args: { contact: parts } })}` : '';
    } catch (error) {
      if (
        error instanceof GraphQLError &&
        error.extensions?.code === 'NOT_FOUND'
      )
        return '';
      throw error;
    }
  }
}

function notCancellable(status: string): GraphQLError {
  return conflictError('publicId', t('errors.orders.notCancellable', { args: { status } }));
}
