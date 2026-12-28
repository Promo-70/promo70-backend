import { describe, expect, it, vi } from 'vitest';
import type { NotificationService } from '../notifications/notifications.service.js';
import { NotificationPaymentNotifier, type ReportedPaymentNotice } from './payment-notifier.js';

const NOTICE: ReportedPaymentNotice = {
  paymentPublicId: '0190b3a0-0000-7000-8000-000000000011',
  salePublicId: '0190b3a0-0000-7000-8000-000000000012',
  amountUsdEquivalent: '125.50',
  duplicateReferenceWarning: true,
};

describe('NotificationPaymentNotifier', () => {
  it('notifies the staff who verify payments, with the payment as reference', async () => {
    const notify = vi.fn(async () => []);
    const notifier = new NotificationPaymentNotifier({ notify } as unknown as NotificationService);

    await notifier.paymentReported(NOTICE);

    expect(notify).toHaveBeenCalledWith({
      permission: 'payments.payment.verify',
      type: 'APPROVAL_PENDING',
      referenceEntity: 'Payment',
      referenceId: NOTICE.paymentPublicId,
      meta: {
        salePublicId: NOTICE.salePublicId,
        amountUsdEquivalent: '125.50',
        duplicateReferenceWarning: true,
      },
    });
  });

  it('never throws when the notice fails, so the reported payment is kept', async () => {
    const notify = vi.fn(async () => {
      throw new Error('inbox down');
    });
    const notifier = new NotificationPaymentNotifier({ notify } as unknown as NotificationService);

    await expect(notifier.paymentReported(NOTICE)).resolves.toBeUndefined();
  });

  it('only logs when NotificationsModule is not loaded', async () => {
    await expect(new NotificationPaymentNotifier().paymentReported(NOTICE)).resolves.toBeUndefined();
  });
});
