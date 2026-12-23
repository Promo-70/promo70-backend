import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import { toGraphQLError } from '../graphql/crud.service.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Transaction client the services receive inside `TransactionService.run()`. */
export type Tx = Prisma.TransactionClient;

export interface TransactionOptions {
  /** Extra attempts after a write conflict or deadlock. Default TRANSACTION_MAX_RETRIES (3). */
  retries?: number;
  /** Default ReadCommitted. Ask for Serializable only when the operation needs it. */
  isolationLevel?: Prisma.TransactionIsolationLevel;
  /** Longest a transaction may run, in milliseconds. Default TRANSACTION_TIMEOUT_MS (10000). */
  timeoutMs?: number;
}

/** Postgres codes for serialization failure and deadlock, as the pg adapter passes them through. */
const RETRYABLE_PG_CODES = new Set(['40001', '40P01']);
const BASE_DELAY_MS = 20;
const MAX_DELAY_MS = 500;

/**
 * Thrown by `idempotent()` when another request inserted the same publicId first. The aborted
 * transaction cannot read any more, so `run()` starts it again and the retry finds the winner.
 */
export class IdempotencyRaceError extends Error {
  constructor(cause: unknown) {
    super('Another request created the same publicId first', { cause });
  }
}

/**
 * One business operation = one `run()`. Writes in `fn` commit together or not at all.
 * Write conflicts and deadlocks (P2034) are retried with a short growing wait; business errors
 * (GraphQLError) are not retried and roll everything back. Database errors leave as the API error contract.
 */
@Injectable()
export class TransactionService {
  private readonly logger = new Logger(TransactionService.name);
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly afterCommitHooks = new WeakMap<
    Tx,
    Array<() => void | Promise<void>>
  >();

  constructor(
    private readonly prisma: PrismaService,
    // Optional so modules that only need PrismaModule (and their tests) need no ConfigModule.
    @Optional() config?: ConfigService,
  ) {
    const env = (key: string): unknown =>
      config ? config.get(key) : process.env[key];
    this.maxRetries = positiveInt(
      env('TRANSACTION_MAX_RETRIES'),
      3,
      'TRANSACTION_MAX_RETRIES',
      true,
    );
    this.timeoutMs = positiveInt(
      env('TRANSACTION_TIMEOUT_MS'),
      10_000,
      'TRANSACTION_TIMEOUT_MS',
      false,
    );
  }

  /**
   * Registers a callback to run only after `tx` commits (PL-18 RT-04).
   * If the transaction rolls back or retries, callbacks from the aborted attempt are discarded.
   * Callback failures are logged and never turn a committed transaction into an error.
   */
  afterCommit(tx: Tx, fn: () => void | Promise<void>): void {
    const list = this.afterCommitHooks.get(tx);
    if (list) {
      list.push(fn);
      return;
    }
    // Outside a tracked TransactionService.run() (e.g. a standalone mock tx): run asynchronously.
    this.runAfterCommit([fn]);
  }

  async run<T>(
    fn: (tx: Tx) => Promise<T>,
    options: TransactionOptions = {},
  ): Promise<T> {
    const retries = options.retries ?? this.maxRetries;
    const transactionOptions = {
      isolationLevel:
        options.isolationLevel ??
        Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: options.timeoutMs ?? this.timeoutMs,
    };

    for (let attempt = 0; ; attempt++) {
      let hooks: Array<() => void | Promise<void>> = [];
      try {
        const result = await this.prisma.$transaction(async (tx) => {
          hooks = [];
          this.afterCommitHooks.set(tx, hooks);
          try {
            return await fn(tx);
          } finally {
            this.afterCommitHooks.delete(tx);
          }
        }, transactionOptions);
        if (hooks.length > 0) {
          this.runAfterCommit(hooks);
        }
        return result;
      } catch (error) {
        hooks = [];
        if (error instanceof GraphQLError) throw error;
        if (!isRetryable(error)) throw toGraphQLError(error);
        if (attempt >= retries) {
          this.logger.warn('Transaction gave up after retries', {
            attempts: attempt + 1,
          });
          throw new GraphQLError(t('errors.transaction.busy'), {
            extensions: { code: 'TRANSACTION_BUSY' },
          });
        }
        await this.sleep(backoff(attempt));
      }
    }
  }

  private runAfterCommit(hooks: Array<() => void | Promise<void>>): void {
    for (const hook of hooks) {
      void Promise.resolve()
        .then(() => hook())
        .catch((err) => {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.error(`afterCommit hook failed: ${message}`);
        });
    }
  }

  /** Overridden in tests. */
  protected sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

/** Write conflict or deadlock (P2034 or its Postgres code), or a lost publicId race. */
export function isRetryable(error: unknown): boolean {
  if (error instanceof IdempotencyRaceError) return true;
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code === 'P2034') return true;
  const meta = (error.meta ?? {}) as {
    driverAdapterError?: { cause?: { originalCode?: string } };
  };
  return RETRYABLE_PG_CODES.has(
    meta.driverAdapterError?.cause?.originalCode ?? '',
  );
}

/** 20, 40, 80 ms... capped at 500 ms, with up to 50% jitter so retries do not collide again. */
function backoff(attempt: number): number {
  const base = Math.min(BASE_DELAY_MS * 2 ** attempt, MAX_DELAY_MS);
  return base + Math.floor(Math.random() * (base / 2));
}

function positiveInt(
  value: unknown,
  fallback: number,
  name: string,
  allowZero: boolean,
): number {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < (allowZero ? 0 : 1)) {
    throw new Error(`${name} must be an integer ${allowZero ? '>= 0' : '> 0'}`);
  }
  return n;
}
