import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import '../i18n/translations.js';
import { validationError } from './validation-error.js';

/**
 * Input helpers for hand-written mutations. GraphQL sends an omitted field as
 * `undefined` and an explicit null as `null`: in updates, `undefined` leaves the
 * column alone and `null` clears it.
 */

/** Value of a column that cannot be empty: REQUIRED when null, or when missing on create. */
export function present<T>(field: string, value: T | null | undefined, create: boolean): T | undefined {
  if (value === undefined && !create) return undefined;
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
    throw validationError(field, 'REQUIRED');
  }
  return value;
}

export function requiredText(field: string, value: string | null | undefined, max: number): string {
  const text = (value ?? '').trim();
  if (!text) throw validationError(field, 'REQUIRED');
  if (text.length > max) throw validationError(field, 'INVALID');
  return text;
}

/** `undefined` stays `undefined`; null or blank becomes null. */
export function optionalText(field: string, value: string | null | undefined, max: number): string | null | undefined {
  if (value === undefined) return undefined;
  const text = (value ?? '').trim();
  if (!text) return null;
  if (text.length > max) throw validationError(field, 'INVALID');
  return text;
}

export interface DecimalRule {
  /** Digits after the point (the column's scale). */
  scale: number;
  /** Total digits (the column's precision). */
  precision: number;
  min?: number;
  greaterThan?: number;
}

/** Validates an exact decimal sent as text against the column's precision and bounds. */
export function decimal(field: string, value: string, rule: DecimalRule): string {
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) throw validationError(field, 'INVALID');
  const [, , whole, fraction = ''] = match;
  const intDigits = whole.replace(/^0+(?=\d)/, '').length;
  if (fraction.length > rule.scale || intDigits > rule.precision - rule.scale) throw validationError(field, 'INVALID');
  const number = Number(value);
  if (rule.min !== undefined && number < rule.min) throw validationError(field, 'INVALID');
  if (rule.greaterThan !== undefined && number <= rule.greaterThan) throw validationError(field, 'INVALID');
  return value.trim();
}

/**
 * The user recorded as author (created_by, verified_by). These operations are open
 * to anyone, but the audit columns must name a real user, so they need a token.
 */
export function requireAuthor(user: { id: bigint } | null | undefined): bigint {
  if (!user) {
    throw new GraphQLError(t('errors.auth.signInRequired'), { extensions: { code: 'UNAUTHENTICATED' } });
  }
  return user.id;
}
