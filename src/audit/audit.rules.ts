import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import type { AuditAction, AuditEntry } from '../common/audit.js';
import { validationError } from '../common/validation-error.js';
import '../i18n/translations.js';

/** Every audit action; `satisfies` makes the compiler flag one missing from `AuditAction`. */
const ACTIONS = {
  CREATE: true,
  UPDATE: true,
  DELETE: true,
  CANCEL: true,
  APPROVE: true,
  REJECT: true,
  LOGIN: true,
  PUBLISH: true,
  IMPORT: true,
  CONFIRM: true,
} as const satisfies Record<AuditAction, true>;

export const AUDIT_ACTIONS = Object.keys(ACTIONS) as readonly AuditAction[];

const AUDIT_ACTION_SET = new Set<string>(AUDIT_ACTIONS);

/** Actions that require a non-empty `reason` under RN-18 (PL-03 RT-02): cancellations, approvals and rejections. */
export const REASON_REQUIRED_ACTIONS: ReadonlySet<AuditAction> =
  new Set<AuditAction>(['CANCEL', 'APPROVE', 'REJECT']);

/** Maximum date range allowed in a single audit query (31 days, PL-03 RT-05). */
export const MAX_AUDIT_RANGE_DAYS = 31;
export const MAX_AUDIT_RANGE_MS = MAX_AUDIT_RANGE_DAYS * 86_400_000;

export const DEFAULT_AUDIT_TAKE = 50;
export const MAX_AUDIT_TAKE = 500;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Secret field names that must NEVER be persisted in `AuditLog.old_values` or `new_values` (PL-03 RT-02).
 * Matched case-insensitively after stripping underscores and hyphens.
 */
export const SECRET_FIELD_KEYS: ReadonlySet<string> = new Set([
  'password',
  'passwordhash',
  'token',
  'tokenhash',
  'accesstoken',
  'refreshtoken',
  'resettoken',
  'verificationtoken',
  'fcmtoken',
  'secret',
  'apikey',
  'authorization',
]);

function isSecretKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[_-]/g, '');
  return SECRET_FIELD_KEYS.has(normalized);
}

function isDecimalLike(value: unknown): value is { toString(): string } {
  if (typeof value !== 'object' || value === null) return false;
  if (Prisma.Decimal.isDecimal(value)) return true;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.toFixed === 'function' &&
    Array.isArray(candidate.d) &&
    typeof candidate.e === 'number' &&
    typeof candidate.s === 'number'
  );
}

function sanitizeValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value))
    return value.map((item: unknown) => sanitizeValue(item));
  if (isDecimalLike(value)) return value.toString();
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (isSecretKey(k)) continue;
      if (v === undefined) continue;
      out[k] = sanitizeValue(v);
    }
    return out;
  }
  return value;
}

/**
 * Normalizes `oldValues` / `newValues` for JSONB storage:
 * - Converts `Prisma.Decimal` and `BigInt` to strings, `Date` to ISO 8601.
 * - Recursively strips secret fields (`password_hash`, `token`, etc.).
 * - Returns `Prisma.DbNull` when omitted/null.
 */
export function normalizeAuditPayload(
  value: object | null | undefined,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (value == null) return Prisma.DbNull;
  return sanitizeValue(value) as Prisma.InputJsonValue;
}

/** Validates an audit entry before writing to `AuditLog` (PL-03 RT-02). */
export function validateAuditEntry(entry: AuditEntry): void {
  if (!AUDIT_ACTION_SET.has(entry.action)) {
    throw validationError('action', 'INVALID');
  }
  if (!entry.entityName?.trim()) {
    throw validationError('entityName', 'REQUIRED');
  }
  // A bad public id is a bug in the caller, not something the user sent: fail as an internal error.
  if (!entry.entityPublicId || !UUID_RE.test(entry.entityPublicId)) {
    throw new Error(
      `Audit entry for ${entry.entityName} has an invalid entityPublicId.`,
    );
  }
  if (REASON_REQUIRED_ACTIONS.has(entry.action) && !entry.reason?.trim()) {
    throw validationError('reason', 'REQUIRED');
  }
}

export interface AuditLogFilterInput {
  from?: Date | null;
  to?: Date | null;
  userId?: bigint | null;
  action?: string | null;
  entityName?: string | null;
  entityPublicId?: string | null;
}

export interface ValidatedAuditFilter {
  from: Date;
  to: Date;
  userId?: bigint;
  action?: AuditAction;
  entityName?: string;
  entityPublicId?: string;
}

/** Validates `auditLogs` / `auditLogsCount` query filters (PL-03 RT-05 & RT-08). */
export function validateAuditFilter(
  filter: AuditLogFilterInput | null | undefined,
): ValidatedAuditFilter {
  if (!filter?.from) throw validationError('from', 'REQUIRED');
  if (!filter?.to) throw validationError('to', 'REQUIRED');

  const from =
    filter.from instanceof Date ? filter.from : new Date(filter.from);
  const to = filter.to instanceof Date ? filter.to : new Date(filter.to);
  if (Number.isNaN(from.getTime())) throw validationError('from', 'INVALID');
  if (Number.isNaN(to.getTime())) throw validationError('to', 'INVALID');

  if (from.getTime() > to.getTime()) {
    throw new GraphQLError(t('errors.audit.invalidDateRange'), {
      extensions: {
        code: 'VAL-001',
        details: { field: 'to', reason: 'INVALID' },
      },
    });
  }
  if (to.getTime() - from.getTime() > MAX_AUDIT_RANGE_MS) {
    throw new GraphQLError(t('errors.audit.dateRangeTooLarge'), {
      extensions: {
        code: 'VAL-001',
        details: { field: 'to', reason: 'INVALID' },
      },
    });
  }

  let action: AuditAction | undefined;
  if (filter.action != null && filter.action.trim() !== '') {
    const normalizedAction = filter.action.trim().toUpperCase();
    if (!AUDIT_ACTION_SET.has(normalizedAction)) {
      throw validationError('action', 'INVALID');
    }
    action = normalizedAction as AuditAction;
  }

  let entityPublicId: string | undefined;
  if (filter.entityPublicId != null && filter.entityPublicId.trim() !== '') {
    const trimmed = filter.entityPublicId.trim();
    if (!UUID_RE.test(trimmed)) {
      throw validationError('entityPublicId', 'INVALID');
    }
    entityPublicId = trimmed;
  }

  const entityName = filter.entityName?.trim() || undefined;
  const userId = filter.userId ?? undefined;

  return {
    from,
    to,
    ...(userId !== undefined ? { userId } : {}),
    ...(action !== undefined ? { action } : {}),
    ...(entityName !== undefined ? { entityName } : {}),
    ...(entityPublicId !== undefined ? { entityPublicId } : {}),
  };
}

/** Validates pagination arguments (`skip` / `take`) for audit queries. */
export function auditPage(
  skip?: number | null,
  take?: number | null,
): { skip: number; take: number } {
  const resolvedSkip = skip ?? 0;
  const resolvedTake = take ?? DEFAULT_AUDIT_TAKE;
  if (!Number.isInteger(resolvedSkip) || resolvedSkip < 0) {
    throw validationError('skip', 'INVALID');
  }
  if (
    !Number.isInteger(resolvedTake) ||
    resolvedTake <= 0 ||
    resolvedTake > MAX_AUDIT_TAKE
  ) {
    throw validationError('take', 'INVALID');
  }
  return { skip: resolvedSkip, take: resolvedTake };
}
