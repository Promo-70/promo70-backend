import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { NotificationService } from '../notifications/notifications.service.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import { exceedsApprovalLimit } from './purchasing.rules.js';

export const PURCHASE_NOTIFIER = Symbol('PURCHASE_NOTIFIER');

/** Who may approve any order: within PURCHASE_APPROVAL_LIMIT_USD (SE-06). */
const APPROVE = 'purchasing.order.approve';
/** Also needed above PURCHASE_APPROVAL_LIMIT_USD (PurchaseApprovalService.approve). */
const APPROVE_UNLIMITED = 'purchasing.order.approve.unlimited';

/**
 * Tells approvers that an order waits for them (SE-05 RF-05) and notifies the creator when
 * decided (SE-06). Dispatches via NotificationService (PL-18) when active; logs otherwise.
 */
export interface PurchaseNotifier {
  approvalPending(purchase: {
    id: bigint;
    publicId: string;
    orderNumber: string;
    totalUsd: Prisma.Decimal | string;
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
    @Optional() private readonly parameters?: SystemParameterService,
  ) {}

  async approvalPending(purchase: {
    publicId: string;
    orderNumber: string;
    totalUsd: Prisma.Decimal | string;
  }): Promise<void> {
    const permissions = await this.approvers(purchase.totalUsd);
    this.logger.log('Purchase order waiting for approval', {
      permissions,
      type: 'APPROVAL_PENDING',
      referenceEntity: 'Purchase',
      referenceId: purchase.publicId,
      orderNumber: purchase.orderNumber,
    });
    if (this.notifications) {
      await this.notifications.notify({
        permission: permissions,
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
    const approved = purchase.status === 'APPROVED';
    this.logger.log('Purchase order decided', {
      type: 'APPROVAL_DECISION',
      decision: purchase.status,
      recipientUserId: purchase.createdBy.toString(),
      referenceEntity: 'Purchase',
      referenceId: purchase.publicId,
      orderNumber: purchase.orderNumber,
    });
    if (this.notifications) {
      await this.notifications.notify({
        userIds: [purchase.createdBy],
        type: 'APPROVAL_DECISION',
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

  /**
   * Permissions the approver of this order needs, all of them: above the limit approving also asks
   * for the unlimited permission. If the limit cannot be read, only those who can approve any amount
   * are told (they can approve this order whatever the limit is).
   */
  private async approvers(
    totalUsd: Prisma.Decimal | string,
  ): Promise<string[]> {
    if (!this.parameters) return [APPROVE];
    try {
      const limit = await this.parameters.get('PURCHASE_APPROVAL_LIMIT_USD');
      return exceedsApprovalLimit(totalUsd, limit)
        ? [APPROVE, APPROVE_UNLIMITED]
        : [APPROVE];
    } catch (error) {
      this.logger.warn(
        `PURCHASE_APPROVAL_LIMIT_USD unavailable, notifying unlimited approvers only: ${error instanceof Error ? error.message : String(error)}`,
      );
      return [APPROVE, APPROVE_UNLIMITED];
    }
  }
}
