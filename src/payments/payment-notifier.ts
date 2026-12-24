import { Injectable, Logger } from '@nestjs/common';

export const PAYMENT_NOTIFIER = Symbol('PAYMENT_NOTIFIER');

/**
 * Notifies collections staff when a customer reports a payment (AF-02 RT-08).
 * Until PL-18 (NotificationService) is implemented, the default implementation logs.
 */
export interface PaymentNotifier {
  paymentReported(payload: {
    paymentPublicId: string;
    salePublicId: string;
    amountUsdEquivalent: string;
    duplicateReferenceWarning: boolean;
  }): Promise<void>;
}

@Injectable()
export class LogPaymentNotifier implements PaymentNotifier {
  private readonly logger = new Logger('PaymentNotifier');

  paymentReported(payload: {
    paymentPublicId: string;
    salePublicId: string;
    amountUsdEquivalent: string;
    duplicateReferenceWarning: boolean;
  }): Promise<void> {
    this.logger.log('Customer payment reported for verification', {
      permission: 'payments.payment.verify',
      type: 'APPROVAL_PENDING',
      referenceEntity: 'Payment',
      referenceId: payload.paymentPublicId,
      salePublicId: payload.salePublicId,
      amountUsdEquivalent: payload.amountUsdEquivalent,
      duplicateReferenceWarning: payload.duplicateReferenceWarning,
    });
    return Promise.resolve();
  }
}
