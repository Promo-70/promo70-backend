import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import '../i18n/translations.js';
import { toGraphQLError } from '../graphql/crud.service.js';
import { validationError } from './validation-error.js';

/** A unique value is already in use: CONFLICT naming the field. */
export function conflictError(field: string, message: string): GraphQLError {
  return new GraphQLError(message, { extensions: { code: 'CONFLICT', details: { field } } });
}

export function notFoundError(): GraphQLError {
  return new GraphQLError(t('errors.database.notFound'), { extensions: { code: 'NOT_FOUND' } });
}

/** VAL-001 INVALID on `field` when the referenced record does not exist (or does not qualify). */
export async function mustExist<T>(field: string, lookup: Promise<T | null>): Promise<T> {
  const found = await lookup;
  if (!found) throw validationError(field, 'INVALID');
  return found;
}

/** Runs a Prisma call and turns its errors into the API error contract. */
export async function db<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    throw toGraphQLError(error);
  }
}

export const DEFAULT_TAKE = 50;
export const MAX_TAKE = 500;

export function page(skip?: number | null, take?: number | null) {
  return { skip: Math.max(skip ?? 0, 0), take: Math.min(Math.max(take ?? DEFAULT_TAKE, 0), MAX_TAKE) };
}
