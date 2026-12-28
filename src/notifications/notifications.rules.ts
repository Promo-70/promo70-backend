import { validationError } from '../common/validation-error.js';
import type {
  DevicePlatform,
  NotificationType,
} from '../generated/prisma/client.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_PLATFORMS = new Set<DevicePlatform>(['ANDROID', 'IOS', 'WEB']);

/**
 * FCM error codes (firebase-admin `MessagingErrorCode`, reported as `messaging/<code>`) that mean the
 * registration token will never work again: the device is deactivated (RT-05).
 */
const INVALID_TOKEN_CODES = new Set([
  'registration-token-not-registered',
  'invalid-registration-token',
  'installation-id-not-registered',
]);

/**
 * Credentials of the Firebase project or of APNs are wrong: retrying cannot help, ops must act.
 * firebase-admin also maps FCM's per-token `SENDER_ID_MISMATCH` to `mismatched-credential`; pass the
 * raw FCM code to `classifyFcmError` to tell it apart (`SENDER_MISMATCH`).
 */
const CREDENTIAL_CODES = new Set([
  'third-party-auth-error',
  'mismatched-credential',
  'authentication-error',
]);

/** The message itself is rejected: sending it again would fail the same way. */
const PERMANENT_CODES = new Set([
  'invalid-argument',
  'invalid-recipient',
  'invalid-payload',
  'invalid-data-payload-key',
  'payload-size-limit-exceeded',
  'invalid-options',
  'invalid-package-name',
]);

/** What to do with one token after FCM rejected it. */
export type FcmErrorKind =
  /** The token is dead: deactivate the device and do not retry. */
  | 'INVALID_TOKEN'
  /** Firebase/APNs credentials are wrong: do not retry, log an error. */
  | 'CREDENTIALS'
  /**
   * FCM `SENDER_ID_MISMATCH`: the token was issued for another Firebase project. Not retried. It is
   * the token's fault only if these credentials can send at all (a wrong service account makes every
   * token mismatch), so the gateway decides whether to deactivate it.
   */
  | 'SENDER_MISMATCH'
  /** The message was rejected: do not retry. */
  | 'PERMANENT'
  /** Network, 5xx, quota: retry with backoff. */
  | 'RETRYABLE';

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

function fcmCode(code: string | null | undefined): string {
  return (code ?? '').trim().toLowerCase().replace(/^messaging\//, '');
}

/**
 * Returns true for permanent FCM registration token errors that must deactivate `UserDevice` (RT-05).
 */
export function isInvalidFcmTokenError(
  code: string | null | undefined,
): boolean {
  return INVALID_TOKEN_CODES.has(fcmCode(code));
}

/**
 * Classifies an FCM send error for one token (RT-05). `invalid-argument` is what FCM v1 answers for a
 * malformed registration token, but also for other invalid fields: it deactivates the device only
 * when the message is about the token, otherwise it is a permanent failure of the message.
 */
export function classifyFcmError(
  code: string | null | undefined,
  message?: string | null,
  /** Raw FCM v1 `FcmError.errorCode` from the response details, when known (e.g. `SENDER_ID_MISMATCH`). */
  fcmErrorCode?: string | null,
): FcmErrorKind {
  const clean = fcmCode(code);
  if (INVALID_TOKEN_CODES.has(clean)) return 'INVALID_TOKEN';
  if (
    clean === 'mismatched-credential' &&
    fcmErrorCode?.trim().toUpperCase() === 'SENDER_ID_MISMATCH'
  )
    return 'SENDER_MISMATCH';
  if (CREDENTIAL_CODES.has(clean)) return 'CREDENTIALS';
  if (clean === 'invalid-argument' && /registration token|\btoken\b/i.test(message ?? ''))
    return 'INVALID_TOKEN';
  if (PERMANENT_CODES.has(clean)) return 'PERMANENT';
  return 'RETRYABLE';
}

/** True when `raw` is a UUID, the type of `NotificationLog.reference_id`. */
export function isUuid(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && UUID_RE.test(raw.trim());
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
    case 'APPROVAL_DECISION': {
      const approved = meta.decision === 'APPROVED';
      const refLabel =
        typeof meta.orderNumber === 'string' && meta.orderNumber.trim()
          ? ` ${meta.orderNumber.trim()}`
          : '';
      defaultTitle = approved ? 'Solicitud aprobada' : 'Solicitud rechazada';
      defaultBody = `Tu solicitud${refLabel} fue ${approved ? 'aprobada' : 'rechazada'}.`;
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
    case 'Payment':
      return 'Pago reportado pendiente de verificación';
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
    case 'Payment': {
      const amount =
        typeof meta.amountUsdEquivalent === 'string' && meta.amountUsdEquivalent.trim()
          ? ` por ${meta.amountUsdEquivalent.trim()} USD`
          : '';
      const duplicate =
        meta.duplicateReferenceWarning === true
          ? ' Su referencia coincide con la de otro pago.'
          : '';
      return `Un cliente reportó un pago${amount} que espera tu verificación.${duplicate}`;
    }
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
