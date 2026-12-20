import { Injectable, Logger } from '@nestjs/common';

export const PURCHASE_NOTIFIER = Symbol('PURCHASE_NOTIFIER');

/**
 * Tells approvers that an order waits for them (SE-05 RF-05). The notification service is PL-18:
 * until it exists, the default implementation only logs. Swap the provider when it is ready.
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

  approvalPending(purchase: {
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
    return Promise.resolve();
  }

  decided(purchase: {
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
    return Promise.resolve();
  }
}
