import { Injectable, Logger } from '@nestjs/common';

export const CASH_CLOSING_NOTIFIER = Symbol('CASH_CLOSING_NOTIFIER');

/**
 * Notifies management when a cash closing difference exceeds tolerance (AF-05 RT-08).
 * Until PL-18 (NotificationService) is implemented, the default implementation logs.
 */
export interface CashClosingNotifier {
  differencePendingAuthorization(payload: {
    posSessionPublicId: string;
    posCode: string;
    exceedingLines: Array<{
      paymentMethodCode: string;
      currencyCode: string;
      differenceAmount: string;
    }>;
  }): Promise<void>;
}

@Injectable()
export class LogCashClosingNotifier implements CashClosingNotifier {
  private readonly logger = new Logger('CashClosingNotifier');

  differencePendingAuthorization(payload: {
    posSessionPublicId: string;
    posCode: string;
    exceedingLines: Array<{
      paymentMethodCode: string;
      currencyCode: string;
      differenceAmount: string;
    }>;
  }): Promise<void> {
    this.logger.log('Cash closing difference requires management authorization', {
      permission: 'cashclosing.difference.authorize',
      type: 'APPROVAL_PENDING',
      referenceEntity: 'POSSession',
      referenceId: payload.posSessionPublicId,
      posCode: payload.posCode,
      exceedingLines: payload.exceedingLines,
    });
    return Promise.resolve();
  }
}
