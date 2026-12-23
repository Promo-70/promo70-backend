import { validationError } from '../common/validation-error.js';
import type {
  DevicePlatform,
  NotificationType,
} from '../generated/prisma/client.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_PLATFORMS = new Set<DevicePlatform>(['ANDROID', 'IOS', 'WEB']);

const INVALID_FCM_CODES = new Set([
  'registration-token-not-registered',
  'invalid-registration-token',
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export interface NotificationTemplateInput {
  type: NotificationType;
  referenceEntity?: string | null;
  referenceId?: string | null;
  title?: string | null;
  body?: string | null;
  /** Optional contextual attributes merged into `dataPayload` (e.g. sku, orderNumber, lines). */
  meta?: Record<string, string | number | boolean | null>;
}

export interface NotificationTemplateOutput {
  title: string;
  body: string;
  dataPayload: Record<string, string | number | boolean | null>;
}

/**
 * Returns true for permanent FCM registration token errors that must deactivate `UserDevice` (RT-05).
 */
export function isInvalidFcmTokenError(code: string | null | undefined): boolean {
  if (!code) return false;
  return INVALID_FCM_CODES.has(code.trim().toLowerCase());
}

/**
 * Pure Spanish notification template builder per `NotificationType` (PL-18 RT-03).
 */
export function buildNotificationContent(
  input: NotificationTemplateInput,
): NotificationTemplateOutput {
  const entity = input.referenceEntity?.trim() || null;
  const refId = input.referenceId?.trim() || null;
  const meta = input.meta ?? {};

  let defaultTitle: string;
  let defaultBody: string;

  switch (input.type) {
    case 'STOCK_ALERT': {
      const label =
        typeof meta.productName === 'string' && meta.productName.trim()
          ? meta.productName.trim()
          : typeof meta.sku === 'string' && meta.sku.trim()
            ? meta.sku.trim()
            : 'un producto';
      defaultTitle = 'Existencia bajo el mínimo';
      defaultBody = `La existencia de ${label} bajó del punto mínimo de reposición.`;
      break;
    }
    case 'APPROVAL_PENDING': {
      defaultTitle = approvalTitleFor(entity);
      defaultBody = approvalBodyFor(entity, meta);
      break;
    }
  }

  const title = (input.title?.trim() || defaultTitle).slice(0, 150);
  const body = input.body?.trim() || defaultBody;

  const dataPayload: Record<string, string | number | boolean | null> = {
    ...meta,
    notificationType: input.type,
    ...(entity ? { referenceEntity: entity } : {}),
    ...(refId ? { referenceId: refId } : {}),
  };

  return { title, body, dataPayload };
}

function approvalTitleFor(entity: string | null): string {
  switch (entity) {
    case 'Purchase':
      return 'Orden de compra pendiente de aprobación';
    case 'StockInventoryCount':
      return 'Ajuste de inventario pendiente de aprobación';
    case 'POSSession':
      return 'Diferencia de caja pendiente de aprobación';
    default:
      return 'Aprobación pendiente';
  }
}

function approvalBodyFor(
  entity: string | null,
  meta: Record<string, string | number | boolean | null>,
): string {
  const refLabel =
    typeof meta.orderNumber === 'string' && meta.orderNumber.trim()
      ? ` (${meta.orderNumber.trim()})`
      : '';
  switch (entity) {
    case 'Purchase':
      return `Hay una orden de compra${refLabel} esperando tu aprobación.`;
    case 'StockInventoryCount':
      return `Un conteo de inventario con diferencias espera tu aprobación.`;
    case 'POSSession':
      return `Un cierre de caja registró diferencias pendientes de autorización.`;
    default:
      return `Tienes una operación${refLabel} pendiente de aprobación.`;
  }
}

/**
 * Builds the string-valued FCM `data` payload so the mobile app navigates straight to the record (RF-03 / RT-02).
 */
export function buildPushData(params: {
  notificationPublicId: string;
  notificationType: NotificationType;
  referenceEntity?: string | null;
  referenceId?: string | null;
}): Record<string, string> {
  return {
    notificationId: params.notificationPublicId,
    notificationType: params.notificationType,
    ...(params.referenceEntity
      ? { referenceEntity: params.referenceEntity }
      : {}),
    ...(params.referenceId ? { referenceId: params.referenceId } : {}),
  };
}

export function parseFcmToken(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('fcmToken', 'REQUIRED');
  }
  const clean = raw.trim();
  if (clean.length > 4096) throw validationError('fcmToken', 'INVALID');
  return clean;
}

export function parseDeviceId(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('deviceId', 'REQUIRED');
  }
  const clean = raw.trim();
  if (clean.length > 100) throw validationError('deviceId', 'INVALID');
  return clean;
}

export function parsePlatform(raw: unknown): DevicePlatform {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('platform', 'REQUIRED');
  }
  const clean = raw.trim().toUpperCase() as DevicePlatform;
  if (!VALID_PLATFORMS.has(clean)) {
    throw validationError('platform', 'INVALID');
  }
  return clean;
}

export function parseAppVersion(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') throw validationError('appVersion', 'INVALID');
  const clean = raw.trim();
  if (!clean) return null;
  if (clean.length > 30) throw validationError('appVersion', 'INVALID');
  return clean;
}

export function parseUuid(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError(field, 'REQUIRED');
  }
  const clean = raw.trim();
  if (!UUID_RE.test(clean)) throw validationError(field, 'INVALID');
  return clean;
}
