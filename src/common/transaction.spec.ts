import { ConfigService } from '@nestjs/config';
import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import {
  IdempotencyRaceError,
  TransactionService,
  isRetryable,
} from './transaction.js';

const known = (code: string, meta: Record<string, unknown> = {}) =>
  new Prisma.PrismaClientKnownRequestError('db error', {
    code,
    clientVersion: 'test',
    meta,
  });

/** A fake client: each $transaction call runs fn with a fake tx; `attempts` scripts what each call throws. */
function setup(attempts: unknown[] = [], env: Record<string, string> = {}) {
  const tx = { tag: 'tx' };
  const calls: unknown[] = [];
  const prisma = {
    $transaction: vi.fn(
      async (fn: (tx: unknown) => Promise<unknown>, options: unknown) => {
        calls.push(options);
        const failure = attempts.shift();
        if (failure) throw failure;
        return fn(tx);
      },
    ),
  };
  const service = new TransactionService(
    prisma as unknown as PrismaService,
    new ConfigService(env),
  );
  const sleeps: number[] = [];
  (service as unknown as { sleep: (ms: number) => Promise<void> }).sleep =
    async (ms) => {
      sleeps.push(ms);
    };
  return { service, prisma, tx, calls, sleeps };
}

describe('TransactionService.run', () => {
  it('passes the transaction client and returns the result', async () => {
    const { service, tx, calls } = setup();
    await expect(service.run(async (client) => ({ client }))).resolves.toEqual({
      client: tx,
    });
    expect(calls[0]).toEqual({
      isolationLevel: 'ReadCommitted',
      timeout: 10_000,
    });
  });

  it('uses the options and the configured timeout', async () => {
    const { service, calls } = setup([], { TRANSACTION_TIMEOUT_MS: '5000' });
    await service.run(async () => 1);
    await service.run(async () => 1, {
      isolationLevel: 'Serializable',
      timeoutMs: 200,
    });
    expect(calls).toEqual([
      { isolationLevel: 'ReadCommitted', timeout: 5000 },
      { isolationLevel: 'Serializable', timeout: 200 },
    ]);
  });

  it('retries a write conflict (P2034) and succeeds', async () => {
    const { service, prisma, sleeps } = setup([known('P2034'), known('P2034')]);
    await expect(service.run(async () => 'ok')).resolves.toBe('ok');
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
    expect(sleeps).toHaveLength(2);
    expect(sleeps[1]).toBeGreaterThanOrEqual(sleeps[0] / 1.5);
  });

  it('retries a deadlock reported with its Postgres code', async () => {
    const deadlock = known('P2010', {
      driverAdapterError: { cause: { originalCode: '40P01' } },
    });
    const { service, prisma } = setup([deadlock]);
    await expect(service.run(async () => 'ok')).resolves.toBe('ok');
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
  });

  it('gives up after the maximum and answers TRANSACTION_BUSY', async () => {
    const { service, prisma } = setup(
      [known('P2034'), known('P2034'), known('P2034')],
      { TRANSACTION_MAX_RETRIES: '2' },
    );
    const error = await service.run(async () => 'ok').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('TRANSACTION_BUSY');
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
  });

  it('honours retries: 0 from the call', async () => {
    const { service, prisma } = setup([known('P2034')]);
    const error = await service
      .run(async () => 'ok', { retries: 0 })
      .catch((e: unknown) => e);
    expect((error as GraphQLError).extensions.code).toBe('TRANSACTION_BUSY');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('does not retry a business error and rethrows it as is', async () => {
    const { service, prisma } = setup();
    const business = new GraphQLError('No hay stock', {
      extensions: { code: 'INSUFFICIENT_STOCK' },
    });
    await expect(
      service.run(async () => {
        throw business;
      }),
    ).rejects.toBe(business);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('turns other database errors into the API error contract without retrying', async () => {
    const { service, prisma } = setup([known('P2003')]);
    const error = await service.run(async () => 'ok').catch((e: unknown) => e);
    expect((error as GraphQLError).extensions).toMatchObject({
      code: 'FOREIGN_KEY',
      prismaCode: 'P2003',
    });
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });

  it('rolls back when a step fails: the error leaves $transaction, which discards the writes', async () => {
    const writes: string[] = [];
    const { service } = setup();
    const failure = service.run(async () => {
      writes.push('order');
      throw new GraphQLError('Pago inválido', {
        extensions: { code: 'VAL-001' },
      });
    });
    await expect(failure).rejects.toThrow('Pago inválido');
    expect(writes).toEqual(['order']);
  });

  it('rejects an invalid configuration at startup', () => {
    expect(() => setup([], { TRANSACTION_MAX_RETRIES: '-1' })).toThrow(
      'TRANSACTION_MAX_RETRIES',
    );
    expect(() => setup([], { TRANSACTION_TIMEOUT_MS: '0' })).toThrow(
      'TRANSACTION_TIMEOUT_MS',
    );
  });
});

/**
 * A fake client whose $transaction runs fn with a new tx per attempt and then "commits"; `afterFn`
 * scripts a failure raised after fn ran (a conflict at commit time or a business error).
 */
function setupCommit(afterFn: unknown[] = []) {
  const events: string[] = [];
  const prisma = {
    $transaction: vi.fn(
      async (fn: (tx: unknown) => Promise<unknown>, _options?: unknown) => {
        const result = await fn({
          attempt: prisma.$transaction.mock.calls.length,
        });
        const failure = afterFn.shift();
        if (failure) throw failure;
        events.push('commit');
        return result;
      },
    ),
  };
  const service = new TransactionService(
    prisma as unknown as PrismaService,
    new ConfigService({}),
  );
  (service as unknown as { sleep: (ms: number) => Promise<void> }).sleep =
    async () => {};
  return { service, prisma, events };
}

/** Lets the hooks scheduled with Promise.resolve().then(...) run. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('TransactionService.afterCommit', () => {
  it('runs the hooks only after the commit and keeps the result of run()', async () => {
    const { service, events } = setupCommit();
    const result = await service.run(async (tx) => {
      service.afterCommit(tx, () => {
        events.push('hook');
      });
      events.push('inside');
      return 42;
    });
    expect(result).toBe(42);
    await tick();
    expect(events).toEqual(['inside', 'commit', 'hook']);
  });

  it('drops the hooks of a transaction that rolls back', async () => {
    const { service } = setupCommit();
    const hook = vi.fn();
    await expect(
      service.run(async (tx) => {
        service.afterCommit(tx, hook);
        throw new GraphQLError('No hay stock', {
          extensions: { code: 'INSUFFICIENT_STOCK' },
        });
      }),
    ).rejects.toThrow('No hay stock');
    await tick();
    expect(hook).not.toHaveBeenCalled();
  });

  it('drops the hooks of an attempt that failed at commit and runs only those of the retry', async () => {
    const { service, prisma } = setupCommit([
      new Prisma.PrismaClientKnownRequestError('conflict', {
        code: 'P2034',
        clientVersion: 'test',
      }),
    ]);
    const calls: unknown[] = [];
    await service.run(async (tx) => {
      service.afterCommit(tx, () => {
        calls.push(tx);
      });
      return 'ok';
    });
    await tick();
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect(calls).toEqual([{ attempt: 2 }]);
  });

  it('logs a failing hook without failing the committed transaction', async () => {
    const { service } = setupCommit();
    const second = vi.fn();
    await expect(
      service.run(async (tx) => {
        service.afterCommit(tx, () => {
          throw new Error('push down');
        });
        service.afterCommit(tx, second);
        return 'ok';
      }),
    ).resolves.toBe('ok');
    await tick();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('keeps isolation and timeout options while tracking hooks', async () => {
    const { service, prisma } = setupCommit();
    await service.run(async () => 1, {
      isolationLevel: 'Serializable',
      timeoutMs: 300,
    });
    expect(prisma.$transaction.mock.calls[0][1]).toEqual({
      isolationLevel: 'Serializable',
      timeout: 300,
    });
  });
});

describe('isRetryable', () => {
  it('accepts write conflicts, deadlocks and publicId races only', () => {
    expect(isRetryable(known('P2034'))).toBe(true);
    expect(
      isRetryable(
        known('P2010', {
          driverAdapterError: { cause: { originalCode: '40001' } },
        }),
      ),
    ).toBe(true);
    expect(isRetryable(new IdempotencyRaceError(known('P2002')))).toBe(true);
    expect(isRetryable(known('P2002'))).toBe(false);
    expect(isRetryable(new Error('boom'))).toBe(false);
  });
});
