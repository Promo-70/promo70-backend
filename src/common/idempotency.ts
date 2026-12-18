import { t } from '@nestjs/i18n';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { conflictError } from './errors.js';
import { IdempotencyRaceError } from './transaction.js';
import { validationError } from './validation-error.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface IdempotentSteps<T> {
  /** Reads the record with this publicId, using the transaction client. */
  find: () => Promise<T | null>;
  /** Creates the record (and anything that goes with it) with this publicId. */
  create: () => Promise<T>;
  /** Whether an existing record matches what this request asked for. */
  same: (existing: T) => boolean;
}

/**
 * Creates a record once per client publicId (UUIDv7 generated on the device). A repeated request
 * gets the record already created; the same publicId with different data is a CONFLICT.
 *
 * Call it inside `TransactionService.run()`: when two requests race, the loser hits the publicId
 * UNIQUE, its transaction is retried, and the retry returns the winner's record.
 */
export async function idempotent<T>(
  publicId: string,
  steps: IdempotentSteps<T>,
): Promise<T> {
  if (typeof publicId !== 'string' || !UUID.test(publicId))
    throw validationError('publicId', 'INVALID');

  const existing = await steps.find();
  if (existing) return checkSame(existing, steps.same);

  try {
    return await steps.create();
  } catch (error) {
    if (isPublicIdConflict(error)) throw new IdempotencyRaceError(error);
    throw error;
  }
}

function checkSame<T>(existing: T, same: (existing: T) => boolean): T {
  if (same(existing)) return existing;
  throw conflictError('publicId', t('errors.transaction.idempotencyMismatch'));
}

/** P2002 on the public_id column (Prisma reports it as the field or the column, depending on the adapter). */
export function isPublicIdConflict(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  )
    return false;
  return /public_?id/i.test(JSON.stringify(error.meta ?? {}));
}
