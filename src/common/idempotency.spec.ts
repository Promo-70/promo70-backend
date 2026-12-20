import { GraphQLError } from 'graphql';
import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { expectValidationError } from './testing/expect-validation-error.js';
import { idempotent, isPublicIdConflict } from './idempotency.js';
import { IdempotencyRaceError } from './transaction.js';

const ID = '019b2f6e-8c3a-7d41-9a2b-3c4d5e6f7a8b';

interface Row {
  publicId: string;
  total: string;
}

/** An in-memory table keyed by publicId. */
function table(rows: Row[] = []) {
  return {
    rows,
    steps(data: Row) {
      return {
        find: vi.fn(
          async () => rows.find((r) => r.publicId === data.publicId) ?? null,
        ),
        create: vi.fn(async () => {
          rows.push(data);
          return data;
        }),
        same: (existing: Row) => existing.total === data.total,
      };
    },
  };
}

const p2002 = (meta: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('unique', {
    code: 'P2002',
    clientVersion: 'test',
    meta,
  });

describe('idempotent', () => {
  it('creates on the first call', async () => {
    const t = table();
    const steps = t.steps({ publicId: ID, total: '10.00' });
    await expect(idempotent(ID, steps)).resolves.toEqual({
      publicId: ID,
      total: '10.00',
    });
    expect(steps.create).toHaveBeenCalledTimes(1);
  });

  it('returns the same record on every repeat and creates it once', async () => {
    const t = table();
    const results = [];
    for (let i = 0; i < 10; i++)
      results.push(
        await idempotent(ID, t.steps({ publicId: ID, total: '10.00' })),
      );
    expect(t.rows).toHaveLength(1);
    expect(new Set(results).size).toBe(1);
  });

  it('rejects the same publicId with different data as CONFLICT and leaves the record alone', async () => {
    const t = table([{ publicId: ID, total: '10.00' }]);
    const steps = t.steps({ publicId: ID, total: '99.00' });
    const error = await idempotent(ID, steps).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'publicId' },
    });
    expect(steps.create).not.toHaveBeenCalled();
    expect(t.rows).toEqual([{ publicId: ID, total: '10.00' }]);
  });

  it('signals a lost race (P2002 on public_id) so the transaction is retried, then returns the winner', async () => {
    const t = table();
    const winner = { publicId: ID, total: '10.00' };
    const racing = {
      ...t.steps(winner),
      create: vi.fn(async () => {
        t.rows.push(winner); // the other request commits first
        throw p2002({ modelName: 'Sale', target: ['public_id'] });
      }),
    };
    await expect(idempotent(ID, racing)).rejects.toBeInstanceOf(
      IdempotencyRaceError,
    );
    // The retried transaction reads the winner
    await expect(idempotent(ID, t.steps(winner))).resolves.toBe(winner);
  });

  it('lets other unique conflicts through unchanged', async () => {
    const other = p2002({
      modelName: 'StockPicking',
      target: ['picking_number'],
    });
    const steps = {
      find: async () => null,
      create: async () => Promise.reject(other),
      same: () => true,
    };
    await expect(idempotent(ID, steps)).rejects.toBe(other);
  });

  it.each(['', 'not-a-uuid', '019b2f6e8c3a7d419a2b3c4d5e6f7a8b'])(
    'rejects publicId %j as VAL-001 INVALID',
    async (bad) => {
      await expectValidationError(
        idempotent(bad, table().steps({ publicId: bad, total: '1' })),
        'publicId',
        'INVALID',
      );
    },
  );
});

describe('isPublicIdConflict', () => {
  it('recognizes the field or column name in any meta shape', () => {
    expect(isPublicIdConflict(p2002({ target: ['publicId'] }))).toBe(true);
    expect(
      isPublicIdConflict(
        p2002({
          driverAdapterError: {
            cause: { constraint: { fields: ['public_id'] } },
          },
        }),
      ),
    ).toBe(true);
    expect(isPublicIdConflict(p2002({ target: ['tax_id'] }))).toBe(false);
  });
});
