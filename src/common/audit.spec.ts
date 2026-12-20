import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import { auditActor, PrismaAuditRecorder, toJson } from './audit.js';
import type { Tx } from './transaction.js';

describe('auditActor', () => {
  it('requires a signed-in user', () => {
    const error = (() => {
      try {
        auditActor(null);
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('UNAUTHENTICATED');
  });

  it('takes the trace id from x-request-id, then traceparent, else a new UUID', () => {
    const user = { id: 3n };
    expect(
      auditActor(user, { req: { headers: { 'x-request-id': 'req-42' } } }),
    ).toEqual({ userId: 3n, traceId: 'req-42' });
    const traceparent =
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    expect(
      auditActor(user, { req: { headers: { traceparent } } }).traceId,
    ).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(
      auditActor(user, {
        req: { headers: { 'x-request-id': 'bad id with spaces' } },
      }).traceId,
    ).toMatch(/^[0-9a-f-]{36}$/);
    expect(auditActor(user).traceId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('toJson', () => {
  it('keeps bigint and Decimal as text and dates as ISO; a missing value is SQL NULL', () => {
    expect(
      toJson({
        id: 5n,
        priceUsd: new Prisma.Decimal('25.50'),
        at: new Date('2026-12-01T00:00:00Z'),
        note: null,
      }),
    ).toEqual({
      id: '5',
      priceUsd: '25.5',
      at: '2026-12-01T00:00:00.000Z',
      note: null,
    });
    expect(toJson(null)).toBe(Prisma.DbNull);
    expect(toJson(undefined)).toBe(Prisma.DbNull);
  });
});

describe('PrismaAuditRecorder', () => {
  it('inserts one AuditLog row through the caller transaction', async () => {
    const create = vi.fn().mockResolvedValue({});
    const tx = { auditLog: { create } } as unknown as Tx;
    await new PrismaAuditRecorder().record(
      { userId: 7n, traceId: 't-1' },
      {
        action: 'DELETE',
        entityName: 'Product',
        entityPublicId: 'p-1',
        oldValues: { id: 1n },
      },
      tx,
    );
    expect(create).toHaveBeenCalledWith({
      data: {
        userId: 7n,
        action: 'DELETE',
        entityName: 'Product',
        entityPublicId: 'p-1',
        oldValues: { id: '1' },
        newValues: Prisma.DbNull,
        reason: null,
        traceId: 't-1',
      },
    });
  });
});
