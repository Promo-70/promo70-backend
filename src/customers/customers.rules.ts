import { validationError } from '../common/validation-error.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ProfileViewer {
  partnerId: bigint | null;
  canReadAny: boolean;
}

/**
 * Pure ownership rule (SC-04 RT-04 / RF-03):
 * staff with `customers.profile.read` can view any customer profile;
 * an authenticated customer can view only their own profile (`partnerId === targetPartnerId`).
 */
export function canViewProfile(
  viewer: ProfileViewer,
  targetPartnerId: bigint | null,
): boolean {
  if (viewer.canReadAny) return true;
  if (viewer.partnerId === null || targetPartnerId === null) return false;
  return viewer.partnerId === targetPartnerId;
}

/**
 * Normalizes a license plate: trims, removes all whitespace, uppercases (SC-04 RF-05).
 * Returns null if absent/empty; throws VALIDATION_ERROR if > 20 chars.
 */
export function normalizePlate(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const clean = raw.replace(/\s+/g, '').toUpperCase();
  if (!clean) return null;
  if (clean.length > 20) throw validationError('licensePlate', 'INVALID');
  return clean;
}

/**
 * Normalizes a VIN: trims, removes all whitespace, uppercases (SC-04 RF-05).
 * Returns null if absent/empty; throws VALIDATION_ERROR if > 50 chars.
 */
export function normalizeVin(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const clean = raw.replace(/\s+/g, '').toUpperCase();
  if (!clean) return null;
  if (clean.length > 50) throw validationError('vin', 'INVALID');
  return clean;
}

export function normalizeAlias(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const clean = raw.trim();
  if (!clean) return null;
  if (clean.length > 100) throw validationError('alias', 'INVALID');
  return clean;
}

export function normalizeNotes(raw: string | null | undefined): string | null {
  if (raw === undefined || raw === null) return null;
  const clean = raw.trim();
  if (!clean) return null;
  if (clean.length > 1000) throw validationError('notes', 'INVALID');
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
