import { Injectable, Logger, Optional } from '@nestjs/common';
import { NotificationService } from '../notifications/notifications.service.js';

export const COUNT_NOTIFIER = Symbol('COUNT_NOTIFIER');

/** What a supervisor needs to review a count with differences. */
export interface PendingCountNotice {
  publicId: string;
  locationId: bigint;
  countedBy: bigint;
  linesWithDifference: number;
}

/**
 * Tells supervisors that a count waits for their approval (SE-08).
 * Dispatches via NotificationService (PL-18) when NotificationsModule is active; logs otherwise.
 */
export interface CountNotifier {
  pendingApproval(notice: PendingCountNotice): Promise<void>;
}

@Injectable()
export class LogCountNotifier implements CountNotifier {
  private readonly logger = new Logger('InventoryCounts');

  constructor(
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  async pendingApproval(notice: PendingCountNotice) {
    this.logger.log('Inventory count pending approval', {
      count: notice.publicId,
      location: notice.locationId.toString(),
      lines: notice.linesWithDifference,
    });
    if (this.notifications) {
      await this.notifications.notify({
        permission: 'inventory.adjustment.approve',
        type: 'APPROVAL_PENDING',
        referenceEntity: 'StockInventoryCount',
        referenceId: notice.publicId,
        meta: {
          locationId: notice.locationId.toString(),
          linesWithDifference: notice.linesWithDifference,
        },
      });
    }
  }
}
