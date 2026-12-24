import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Tx } from '../common/transaction.js';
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
 * With `tx`, the inbox notice is written in the count's transaction (a rolled-back or retried
 * count leaves none) and the push leaves after the commit. Never throws: a failed notice is
 * logged and the count is kept.
 */
export interface CountNotifier {
  pendingApproval(notice: PendingCountNotice, tx?: Tx): Promise<void>;
}

@Injectable()
export class LogCountNotifier implements CountNotifier {
  private readonly logger = new Logger('InventoryCounts');

  constructor(
    @Optional() private readonly notifications?: NotificationService,
  ) {}

  async pendingApproval(notice: PendingCountNotice, tx?: Tx) {
    this.logger.log('Inventory count pending approval', {
      count: notice.publicId,
      location: notice.locationId.toString(),
      lines: notice.linesWithDifference,
    });
    if (!this.notifications) return;
    try {
      await this.notifications.notify(
        {
          permission: 'inventory.adjustment.approve',
          type: 'APPROVAL_PENDING',
          referenceEntity: 'StockInventoryCount',
          referenceId: notice.publicId,
          meta: {
            locationId: notice.locationId.toString(),
            linesWithDifference: notice.linesWithDifference,
          },
        },
        tx,
      );
    } catch (error) {
      this.logger.error(
        `Count approval notification failed for ${notice.publicId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
