import { Injectable, Logger, Optional } from '@nestjs/common';
import { NotificationService } from '../notifications/notifications.service.js';

export const CASH_CLOSING_NOTIFIER = Symbol('CASH_CLOSING_NOTIFIER');

/** A closing whose difference exceeds tolerance and needs management authorization. */
export interface CashDifferenceNotice {
  posSessionPublicId: string;
  posCode: string;
  exceedingLines: Array<{
    paymentMethodCode: string;
    currencyCode: string;
    differenceAmount: string;
  }>;
}

/**
 * Notifies management when a cash closing difference exceeds tolerance (AF-05 RT-08).
 * Dispatches an APPROVAL_PENDING notice (inbox + push, PL-18) to the active staff holding
 * `cashclosing.difference.authorize`; logs it as well. The closing itself is rejected and rolled
 * back, so the notice is sent outside its transaction. Never throws: a failed notice is logged.
 */
export interface CashClosingNotifier {
  differencePendingAuthorization(payload: CashDifferenceNotice): Promise<void>;
}

@Injectable()
export class NotificationCashClosingNotifier implements CashClosingNotifier {
  private readonly logger = new Logger('CashClosingNotifier');

  constructor(@Optional() private readonly notifications?: NotificationService) {}

  async differencePendingAuthorization(payload: CashDifferenceNotice): Promise<void> {
    this.logger.log('Cash closing difference requires management authorization', {
      permission: 'cashclosing.difference.authorize',
      type: 'APPROVAL_PENDING',
      referenceEntity: 'POSSession',
      referenceId: payload.posSessionPublicId,
      posCode: payload.posCode,
      exceedingLines: payload.exceedingLines,
    });
    if (!this.notifications) return;
    try {
      await this.notifications.notify({
        permission: 'cashclosing.difference.authorize',
        type: 'APPROVAL_PENDING',
        referenceEntity: 'POSSession',
        referenceId: payload.posSessionPublicId,
        meta: {
          posCode: payload.posCode,
          exceedingLines: payload.exceedingLines.length,
          differences: payload.exceedingLines
            .map((l) => `${l.paymentMethodCode} ${l.currencyCode} ${l.differenceAmount}`)
            .join('; '),
        },
      });
    } catch (error) {
      this.logger.error(
        `Cash closing notification failed for ${payload.posSessionPublicId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
