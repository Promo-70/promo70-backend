import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import { CrudService, MAX_TAKE, toGraphQLError } from './crud.service.js';

const known = (code: string, meta?: Record<string, unknown>) =>
  new Prisma.PrismaClientKnownRequestError('error', { code, clientVersion: 'test', meta });

describe('toGraphQLError', () => {
  let i18n: I18nContext;

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  it('translates the message for the request locale', () => {
    const en = i18n.run('en', () => toGraphQLError(known('P2025'))) as GraphQLError;
    const es = i18n.run('es', () => toGraphQLError(known('P2025'))) as GraphQLError;
    expect(en.message).toBe('The record does not exist.');
    expect(es.message).toBe('El registro no existe.');
  });

  it('names the violated CHECK constraint in the message', () => {
    const cause = { originalCode: '23514', originalMessage: 'violates check constraint "motor_cilindrada"' };
    const error = i18n.run('en', () => toGraphQLError(known('P2039', { driverAdapterError: { cause } }))) as GraphQLError;
    expect(error.message).toBe('The record violates the constraint motor_cilindrada.');
  });

  it('maps missing and duplicate records', () => {
    expect((toGraphQLError(known('P2025')) as GraphQLError).extensions.code).toBe('NOT_FOUND');
    expect((toGraphQLError(known('P2002', { target: ['name'] })) as GraphQLError).extensions).toMatchObject({
      code: 'CONFLICT',
      target: ['name'],
    });
  });

  it('maps a CHECK violation with the constraint name and no row data', () => {
    const error = toGraphQLError(
      known('P2039', {
        modelName: 'Engine',
        driverAdapterError: {
          cause: {
            originalCode: '23514',
            originalMessage: 'new row for relation "Engine" violates check constraint "motor_cilindrada"',
            detail: 'Failing row contains (2, secret-value, ...)',
          },
        },
      }),
    ) as GraphQLError;

    expect(error.extensions).toEqual({ code: 'CONSTRAINT', constraint: 'motor_cilindrada', model: 'Engine' });
    expect(JSON.stringify(error.extensions)).not.toContain('secret-value');
  });

  it('maps deleting a user with audit rows to a translated CONFLICT (RNF-02)', () => {
    const fk = known('P2003', {
      modelName: 'User',
      driverAdapterError: {
        cause: {
          kind: 'ForeignKeyConstraintViolation',
          constraint: { index: 'AuditLog_user_id_fkey' },
          originalCode: '23503',
          originalMessage:
            'update or delete on table "User" violates foreign key constraint "AuditLog_user_id_fkey" on table "AuditLog"',
        },
      },
    });
    const en = i18n.run('en', () => toGraphQLError(fk)) as GraphQLError;
    const es = i18n.run('es', () => toGraphQLError(fk)) as GraphQLError;
    expect(en.extensions).toEqual({ code: 'CONFLICT', details: { field: 'id' } });
    expect(en.message).toBe('This user has audit log entries and cannot be deleted; deactivate it instead.');
    expect(es.message).toBe('Este usuario tiene registros de auditoría y no se puede eliminar; desactívalo.');
  });

  it('maps the append-only trigger (55000) to a translated CONFLICT', () => {
    const error = i18n.run('en', () =>
      toGraphQLError(
        known('P2039', {
          driverAdapterError: {
            cause: { originalCode: '55000', originalMessage: 'AuditLog is append-only: UPDATE is not allowed (RNF-02)' },
          },
        }),
      ),
    ) as GraphQLError;
    expect(error.extensions.code).toBe('CONFLICT');
    expect(error.message).toBe('The audit log is append-only: its entries cannot be changed or deleted.');
  });

  it('keeps other foreign key errors generic', () => {
    const error = toGraphQLError(
      known('P2003', { driverAdapterError: { cause: { constraint: { index: 'Sale_partner_id_fkey' } } } }),
    ) as GraphQLError;
    expect(error.extensions.code).toBe('FOREIGN_KEY');
  });

  it('does not expose the Postgres detail on unknown errors', () => {
    const error = toGraphQLError(known('P2039', { driverAdapterError: { cause: { detail: 'Failing row contains (secret-value)' } } }));
    expect(JSON.stringify((error as GraphQLError).extensions)).not.toContain('secret-value');
  });

  it('passes through errors that are not from Prisma', () => {
    const other = new Error('otro');
    expect(toGraphQLError(other)).toBe(other);
  });
});

describe('CrudService', () => {
  const delegate = {
    findMany: vi.fn().mockResolvedValue([]),
    update: vi.fn().mockResolvedValue({}),
  };
  const crud = new CrudService({ car: delegate } as unknown as PrismaService);

  beforeEach(() => vi.clearAllMocks());

  it('caps take and drops undefined filters', async () => {
    await crud.findMany('car', { where: { carModelId: 1n, engineId: undefined }, take: 10_000 });
    expect(delegate.findMany).toHaveBeenCalledWith({
      where: { carModelId: 1n },
      skip: 0,
      take: MAX_TAKE,
      orderBy: { id: 'asc' },
    });
  });

  it('touches updatedAt only on models that have it', async () => {
    await crud.update('car', 1n, { versionTrim: 'XEI', yearTo: undefined }, true);
    expect(delegate.update).toHaveBeenCalledWith({
      where: { id: 1n },
      data: { versionTrim: 'XEI', updatedAt: expect.any(Date) },
    });

    await crud.update('car', 1n, { versionTrim: 'XEI' }, false);
    expect(delegate.update).toHaveBeenLastCalledWith({ where: { id: 1n }, data: { versionTrim: 'XEI' } });
  });
});
