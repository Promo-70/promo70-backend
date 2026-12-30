import { Injectable, Logger, Optional } from '@nestjs/common';
import { NotificationService } from '../notifications/notifications.service.js';

export const PAYMENT_NOTIFIER = Symbol('PAYMENT_NOTIFIER');

/** What collections staff need to find a reported payment. */
export interface ReportedPaymentNotice {
  paymentPublicId: string;
  salePublicId: string;
  amountUsdEquivalent: string;
  duplicateReferenceWarning: boolean;
}

/**
 * Notifies collections staff when a customer reports a payment (AF-02 RT-08).
 * Dispatches an APPROVAL_PENDING notice (inbox + push, PL-18) to the active staff holding
 * `payments.payment.verify`; logs it as well. Called after the payment is committed. Never throws:
 * a failed notice is logged and the payment is kept.
 */
export interface PaymentNotifier {
  paymentReported(payload: ReportedPaymentNotice): Promise<void>;
}

@Injectable()
export class NotificationPaymentNotifier implements PaymentNotifier {
  private readonly logger = new Logger('PaymentNotifier');

  constructor(@Optional() private readonly notifications?: NotificationService) {}

  async paymentReported(payload: ReportedPaymentNotice): Promise<void> {
    this.logger.log('Customer payment reported for verification', {
      permission: 'payments.payment.verify',
      type: 'APPROVAL_PENDING',
      referenceEntity: 'Payment',
      referenceId: payload.paymentPublicId,
      salePublicId: payload.salePublicId,
      amountUsdEquivalent: payload.amountUsdEquivalent,
      duplicateReferenceWarning: payload.duplicateReferenceWarning,
    });
    if (!this.notifications) return;
    try {
      await this.notifications.notify({
        permission: 'payments.payment.verify',
        type: 'APPROVAL_PENDING',
        referenceEntity: 'Payment',
        referenceId: payload.paymentPublicId,
        meta: {
          salePublicId: payload.salePublicId,
          amountUsdEquivalent: payload.amountUsdEquivalent,
          duplicateReferenceWarning: payload.duplicateReferenceWarning,
        },
      });
    } catch (error) {
      this.logger.error(
        `Payment notification failed for ${payload.paymentPublicId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
