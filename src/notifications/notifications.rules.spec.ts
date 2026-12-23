import { describe, expect, it } from 'vitest';
import {
  buildNotificationContent,
  buildPushData,
  isInvalidFcmTokenError,
  parseAppVersion,
  parseDeviceId,
  parseFcmToken,
  parsePlatform,
} from './notifications.rules.js';

describe('notifications.rules (PL-18)', () => {
  it('builds Spanish templates and dataPayload for STOCK_ALERT and APPROVAL_PENDING', () => {
    const stock = buildNotificationContent({
      type: 'STOCK_ALERT',
      referenceEntity: 'Product',
      referenceId: '01950000-0000-7000-8000-000000000010',
      meta: { productName: 'Filtro de aceite Corolla', sku: 'FLT-001' },
    });
    expect(stock.title).toBe('Existencia bajo el mínimo');
    expect(stock.body).toContain('Filtro de aceite Corolla');
    expect(stock.dataPayload).toMatchObject({
      notificationType: 'STOCK_ALERT',
      referenceEntity: 'Product',
      referenceId: '01950000-0000-7000-8000-000000000010',
      sku: 'FLT-001',
    });

    const purchase = buildNotificationContent({
      type: 'APPROVAL_PENDING',
      referenceEntity: 'Purchase',
      referenceId: '01950000-0000-7000-8000-000000000020',
      meta: { orderNumber: 'OC-000042' },
    });
    expect(purchase.title).toBe('Orden de compra pendiente de aprobación');
    expect(purchase.body).toContain('OC-000042');

    const count = buildNotificationContent({
      type: 'APPROVAL_PENDING',
      referenceEntity: 'StockInventoryCount',
      referenceId: '01950000-0000-7000-8000-000000000030',
    });
    expect(count.title).toBe('Ajuste de inventario pendiente de aprobación');

    const cash = buildNotificationContent({
      type: 'APPROVAL_PENDING',
      referenceEntity: 'POSSession',
      referenceId: '01950000-0000-7000-8000-000000000040',
    });
    expect(cash.title).toBe('Diferencia de caja pendiente de aprobación');
  });

  it('builds FCM string data payload with notificationId and reference fields', () => {
    expect(
      buildPushData({
        notificationPublicId: '01950000-0000-7000-8000-000000000099',
        notificationType: 'STOCK_ALERT',
        referenceEntity: 'Product',
        referenceId: '01950000-0000-7000-8000-000000000010',
      }),
    ).toEqual({
      notificationId: '01950000-0000-7000-8000-000000000099',
      notificationType: 'STOCK_ALERT',
      referenceEntity: 'Product',
      referenceId: '01950000-0000-7000-8000-000000000010',
    });
  });

  it('classifies permanent invalid FCM token error codes vs transient errors', () => {
    expect(isInvalidFcmTokenError('registration-token-not-registered')).toBe(
      true,
    );
    expect(
      isInvalidFcmTokenError('messaging/registration-token-not-registered'),
    ).toBe(true);
    expect(isInvalidFcmTokenError('invalid-registration-token')).toBe(true);
    expect(
      isInvalidFcmTokenError('messaging/invalid-registration-token'),
    ).toBe(true);
    expect(isInvalidFcmTokenError('messaging/internal-error')).toBe(false);
    expect(isInvalidFcmTokenError('messaging/server-unavailable')).toBe(false);
    expect(isInvalidFcmTokenError(null)).toBe(false);
  });

  it('validates device registration fields', () => {
    expect(parseFcmToken('  tok-123  ')).toBe('tok-123');
    expect(() => parseFcmToken('')).toThrow();
    expect(parseDeviceId('dev-01')).toBe('dev-01');
    expect(() => parseDeviceId('   ')).toThrow();
    expect(parsePlatform('android')).toBe('ANDROID');
    expect(parsePlatform('IOS')).toBe('IOS');
    expect(parsePlatform('WEB')).toBe('WEB');
    expect(() => parsePlatform('WINDOWS')).toThrow();
    expect(parseAppVersion('1.2.0')).toBe('1.2.0');
    expect(parseAppVersion('   ')).toBeNull();
  });
});
