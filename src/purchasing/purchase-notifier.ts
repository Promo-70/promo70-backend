import { Injectable, Logger, Optional } from '@nestjs/common';
import { NotificationService } from '../notifications/notifications.service.js';

export const PURCHASE_NOTIFIER = Symbol('PURCHASE_NOTIFIER');

/**
 * Tells approvers that an order waits for them (SE-05 RF-05) and notifies the creator when
 * decided (SE-06). Dispatches via NotificationService (PL-18) when active; logs otherwise.
 */
export interface PurchaseNotifier {
  approvalPending(purchase: {
    id: bigint;
    publicId: string;
    orderNumber: string;
  }): Promise<void>;
  /** Tells whoever issued the order that it was approved or rejected (SE-06). */
  decided(purchase: {
    publicId: string;
    orderNumber: string;
    status: string;
    createdBy: bigint;
  }): Promise<void>;
}

@Injectable()
export class LogPurchaseNotifier implements PurchaseNotifier {
  private readonly logger = new Logger('PurchaseNotifier');

  constructor(
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  async approvalPending(purchase: {
    publicId: string;
    orderNumber: string;
  }): Promise<void> {
    this.logger.log('Purchase order waiting for approval', {
      permission: 'purchasing.order.approve',
      type: 'APPROVAL_PENDING',
      referenceEntity: 'Purchase',
      referenceId: purchase.publicId,
      orderNumber: purchase.orderNumber,
    });
    if (this.notifications) {
      await this.notifications.notify({
        permission: 'purchasing.order.approve',
        type: 'APPROVAL_PENDING',
        referenceEntity: 'Purchase',
        referenceId: purchase.publicId,
        meta: { orderNumber: purchase.orderNumber },
      });
    }
  }

  async decided(purchase: {
    publicId: string;
    orderNumber: string;
    status: string;
    createdBy: bigint;
  }): Promise<void> {
    this.logger.log('Purchase order decided', {
      type:
        purchase.status === 'APPROVED'
          ? 'PURCHASE_APPROVED'
          : 'PURCHASE_REJECTED',
      recipientUserId: purchase.createdBy.toString(),
      referenceEntity: 'Purchase',
      referenceId: purchase.publicId,
      orderNumber: purchase.orderNumber,
    });
    if (this.notifications) {
      const approved = purchase.status === 'APPROVED';
      await this.notifications.notify({
        userIds: [purchase.createdBy],
        type: 'APPROVAL_PENDING',
        referenceEntity: 'Purchase',
        referenceId: purchase.publicId,
        title: approved
          ? 'Orden de compra aprobada'
          : 'Orden de compra rechazada',
        body: approved
          ? `La orden de compra ${purchase.orderNumber} fue aprobada.`
          : `La orden de compra ${purchase.orderNumber} fue rechazada.`,
        meta: {
          orderNumber: purchase.orderNumber,
          decision: purchase.status,
        },
      });
    }
  }
}
