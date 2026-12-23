import { Injectable, Logger } from '@nestjs/common';

export const COUNT_NOTIFIER = Symbol('COUNT_NOTIFIER');

/** What a supervisor needs to review a count with differences. */
export interface PendingCountNotice {
  publicId: string;
  locationId: bigint;
  countedBy: bigint;
  linesWithDifference: number;
}

/**
 * Tells supervisors that a count waits for their approval (SE-08). PL-18 (notifications) will bind
 * a real channel; until then it is logged.
 */
export interface CountNotifier {
  pendingApproval(notice: PendingCountNotice): Promise<void>;
}

@Injectable()
export class LogCountNotifier implements CountNotifier {
  private readonly logger = new Logger('InventoryCounts');

  pendingApproval(notice: PendingCountNotice) {
    this.logger.log('Inventory count pending approval', {
      count: notice.publicId,
      location: notice.locationId.toString(),
      lines: notice.linesWithDifference,
    });
    return Promise.resolve();
  }
}
