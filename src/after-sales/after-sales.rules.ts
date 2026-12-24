import { Prisma, type WarrantyStatus } from '../generated/prisma/client.js';
import { validationError } from '../common/validation-error.js';
import { caracasDay } from '../sales/sales.rules.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QTY_RE = /^\d{1,15}(\.\d{1,3})?$/;
export const MAX_EVIDENCE_URLS = 10;

export type DecimalInput = Prisma.Decimal | string | number;

export const WARRANTY_STATUS_LABELS: Record<WarrantyStatus, string> = {
  UNDER_REVIEW: 'En revisión',
  IN_CUSTODY: 'En custodia',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
  RESOLVED: 'Resuelto',
};

export const WARRANTY_RESOLUTION_TYPES = [
  'CREDIT_NOTE',
  'REPLACEMENT',
  'REJECTED',
] as const;
export type WarrantyResolutionType = (typeof WARRANTY_RESOLUTION_TYPES)[number];

/**
 * Allowed state machine transitions for WarrantyClaim (SC-02 RT-03):
 * UNDER_REVIEW -> IN_CUSTODY -> APPROVED | REJECTED; APPROVED -> RESOLVED. Every step is persisted:
 * an approved CREDIT_NOTE / REPLACEMENT is stored APPROVED before it is executed and RESOLVED.
 * UNDER_REVIEW -> REJECTED closes a claim whose part never (fully) arrived: the customer withdrew it
 * or never handed it in. Without it such a claim could never close, and its sale never be annulled
 * (GC-10 refuses a sale with open claims).
 */
const ALLOWED_TRANSITIONS: Record<WarrantyStatus, readonly WarrantyStatus[]> = {
  UNDER_REVIEW: ['IN_CUSTODY', 'REJECTED'],
  IN_CUSTODY: ['APPROVED', 'REJECTED'],
  APPROVED: ['RESOLVED'],
  REJECTED: [],
  RESOLVED: [],
};

/** Pure state-machine guard (SC-02 RT-03). */
export function canTransition(
  from: WarrantyStatus,
  to: WarrantyStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function isClosedClaim(status: WarrantyStatus): boolean {
  return status === 'RESOLVED' || status === 'REJECTED';
}

export function parseVerifiedCause(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('verifiedTechnicalCause', 'REQUIRED');
  }
  const clean = raw.trim();
  if (clean.length > 1000) {
    throw validationError('verifiedTechnicalCause', 'INVALID');
  }
  return clean;
}

export function parseResolutionType(raw: unknown): WarrantyResolutionType {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('resolutionType', 'REQUIRED');
  }
  const clean = raw.trim().toUpperCase();
  if (
    !(WARRANTY_RESOLUTION_TYPES as readonly string[]).includes(clean)
  ) {
    throw validationError('resolutionType', 'INVALID');
  }
  return clean as WarrantyResolutionType;
}

export function parseResolutionNotes(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('resolutionNotes', 'REQUIRED');
  }
  const clean = raw.trim();
  if (clean.length > 1000) {
    throw validationError('resolutionNotes', 'INVALID');
  }
  return clean;
}

/**
 * Pure rule (SC-01 RT-03 / RF-02): returns the last Caracas calendar day covered by warranty,
 * calculated as `caracasDay(deliveredAt) + coverageDays`.
 */
export function coverageDeadline(deliveredAt: Date, coverageDays: number): Date {
  const start = caracasDay(deliveredAt);
  const deadline = new Date(start.getTime());
  deadline.setUTCDate(deadline.getUTCDate() + Math.max(0, Math.floor(coverageDays)));
  return deadline;
}

/**
 * Pure rule (SC-01 RT-03): inclusive check on Caracas calendar day (`caracasDay(now) <= deadline`).
 */
export function isWithinCoverage(now: Date, deadline: Date): boolean {
  return caracasDay(now).getTime() <= deadline.getTime();
}

/**
 * Pure rule (SC-01 RT-03 / RF-03): remaining quantity available to claim on a sale line,
 * discounting quantities already claimed in non-rejected claims.
 */
export function availableToClaim(
  boughtQty: DecimalInput,
  alreadyClaimedQty: DecimalInput,
): Prisma.Decimal {
  const bought = new Prisma.Decimal(boughtQty);
  const claimed = new Prisma.Decimal(alreadyClaimedQty);
  return Prisma.Decimal.max(
    bought.minus(claimed),
    new Prisma.Decimal(0),
  ).toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
}

export function formatClaimNumber(seq: bigint, now: Date): string {
  const year = now.getUTCFullYear();
  return `GAR-${year}-${String(seq).padStart(6, '0')}`;
}

export function parseUuid(raw: unknown, field: string): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError(field, 'REQUIRED');
  }
  const clean = raw.trim();
  if (!UUID_RE.test(clean)) throw validationError(field, 'INVALID');
  return clean;
}

export function parseClaimedQty(raw: unknown): Prisma.Decimal {
  return parseQty(raw, 'claimedQty');
}

/** A quantity > 0 with up to 3 decimals, as VAL-001 on `field` otherwise. */
export function parseQty(raw: unknown, field: string): Prisma.Decimal {
  if (raw === undefined || raw === null || raw === '') {
    throw validationError(field, 'REQUIRED');
  }
  const text = String(raw).trim();
  if (!QTY_RE.test(text)) throw validationError(field, 'INVALID');
  const dec = new Prisma.Decimal(text);
  if (!dec.isFinite() || dec.lte(0)) {
    throw validationError(field, 'INVALID');
  }
  return dec.toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
}

export function parseClaimReason(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw validationError('reason', 'REQUIRED');
  }
  const clean = raw.trim();
  if (clean.length > 1000) throw validationError('reason', 'INVALID');
  return clean;
}

export function parseEvidenceUrls(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_EVIDENCE_URLS) {
    throw validationError('evidenceUrls', 'INVALID');
  }
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw validationError('evidenceUrls', 'INVALID');
    }
    const clean = item.trim();
    if (!/^https?:\/\/[^\s/]+/i.test(clean) || clean.length > 1000) {
      throw validationError('evidenceUrls', 'INVALID');
    }
    result.push(clean);
  }
  return result;
}
