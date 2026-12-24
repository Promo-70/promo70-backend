import { requiredText } from '../common/input.js';
import { validationError } from '../common/validation-error.js';
import type { POSSessionStatus } from '../generated/prisma/client.js';

const POS_CODE = /^[A-Z0-9][A-Z0-9_-]{0,29}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_STATUSES: readonly POSSessionStatus[] = [
  'OPEN',
  'CLOSING_CONTROL',
  'CLOSED_MATCHED',
  'CLOSED_WITH_DIFFERENCE',
];

/** POS code: letters, digits, `-` and `_`, up to 30, stored in upper case (CAJA-01). */
export function parsePosCode(raw: string | null | undefined): string {
  const code = (raw ?? '').trim().toUpperCase();
  if (!code) throw validationError('code', 'REQUIRED');
  if (!POS_CODE.test(code)) throw validationError('code', 'INVALID');
  return code;
}

export function parsePosName(raw: string | null | undefined): string {
  return requiredText('name', raw, 100);
}

export function parseRequiredUuid(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || !raw.trim())
    throw validationError(field, 'REQUIRED');
  const clean = raw.trim();
  if (!UUID.test(clean)) throw validationError(field, 'INVALID');
  return clean;
}

export function parseSessionStatus(
  raw: string | null | undefined,
): POSSessionStatus | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const value = raw.trim().toUpperCase();
  if (!(SESSION_STATUSES as readonly string[]).includes(value))
    throw validationError('status', 'INVALID');
  return value as POSSessionStatus;
}
