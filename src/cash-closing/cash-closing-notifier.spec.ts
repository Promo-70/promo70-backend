import { describe, expect, it, vi } from 'vitest';
import type { NotificationService } from '../notifications/notifications.service.js';
import {
  type CashDifferenceNotice,
  NotificationCashClosingNotifier,
} from './cash-closing-notifier.js';

const NOTICE: CashDifferenceNotice = {
  posSessionPublicId: '0190b3a0-0000-7000-8000-000000000021',
  posCode: 'CAJA-01',
  exceedingLines: [
    { paymentMethodCode: 'CASH', currencyCode: 'USD', differenceAmount: '-20.00' },
    { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', differenceAmount: '150.00' },
  ],
};

describe('NotificationCashClosingNotifier', () => {
  it('notifies the staff who authorize differences, with the POS session as reference', async () => {
    const notify = vi.fn(async () => []);
    const notifier = new NotificationCashClosingNotifier({
      notify,
    } as unknown as NotificationService);

    await notifier.differencePendingAuthorization(NOTICE);

    expect(notify).toHaveBeenCalledWith({
      permission: 'cashclosing.difference.authorize',
      type: 'APPROVAL_PENDING',
      referenceEntity: 'POSSession',
      referenceId: NOTICE.posSessionPublicId,
      meta: {
        posCode: 'CAJA-01',
        exceedingLines: 2,
        differences: 'CASH USD -20.00; PAGO_MOVIL VES 150.00',
      },
    });
  });

  it('never throws when the notice fails', async () => {
    const notify = vi.fn(async () => {
      throw new Error('inbox down');
    });
    const notifier = new NotificationCashClosingNotifier({
      notify,
    } as unknown as NotificationService);

    await expect(notifier.differencePendingAuthorization(NOTICE)).resolves.toBeUndefined();
  });
});
