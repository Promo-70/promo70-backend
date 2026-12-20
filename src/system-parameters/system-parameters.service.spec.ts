import type { GraphQLError } from 'graphql';
import type { AuditActor, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { SystemParameterService } from './system-parameters.service.js';
import { FakeSystemParametersRepository } from './testing/fake-system-parameters.repository.js';

const ACTOR: AuditActor = { userId: 7n, traceId: 'trace-1' };

function setup(options: { auditFails?: boolean } = {}) {
  const repo = new FakeSystemParametersRepository();
  const tx = {} as Tx;
  // Rolls the fake repository back when the work fails, like a database transaction
  const transactions = {
    run: vi.fn(async <T>(fn: (t: Tx) => Promise<T>) => {
      const snapshot = structuredClone(repo.rows);
      try {
        return await fn(tx);
      } catch (error) {
        repo.rows = snapshot;
        throw error;
      }
    }),
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() =>
      options.auditFails
        ? Promise.reject(new Error('audit down'))
        : Promise.resolve(),
    ),
  } satisfies AuditRecorder;
  return {
    repo,
    tx,
    audit,
    service: new SystemParameterService(repo, transactions, audit),
  };
}

describe('SystemParameterService', () => {
  it('get() returns the typed value', async () => {
    const { service } = setup();
    await expect(service.get('QUOTE_VALIDITY_DAYS')).resolves.toBe(15);
    expect((await service.get('CASH_DIFF_TOLERANCE_USD')).toFixed(2)).toBe(
      '1.00',
    );
    await expect(service.get('BUSINESS_CONTACT_INFO')).resolves.toMatchObject({
      email: 'contacto@karsys.local',
    });
  });

  it('update stores the value, the user and an audit entry with old value, new value and reason', async () => {
    const { service, repo, audit, tx } = setup();
    const updated = await service.update(
      { key: 'quote_validity_days', value: '30', reason: 'Nueva política' },
      ACTOR,
    );
    expect(updated).toMatchObject({ paramValue: '30', updatedBy: 7n });
    expect(repo.locked).toEqual(['QUOTE_VALIDITY_DAYS']);
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      expect.objectContaining({
        action: 'UPDATE',
        entityName: 'SystemParameter',
        oldValues: expect.objectContaining({ paramValue: '15' }),
        newValues: expect.objectContaining({ paramValue: '30' }),
        reason: 'Nueva política',
      }),
      tx,
    );
    await expect(service.get('QUOTE_VALIDITY_DAYS')).resolves.toBe(30);
  });

  it('nothing is saved when the audit entry fails', async () => {
    const { service } = setup({ auditFails: true });
    await expect(
      service.update(
        { key: 'QUOTE_VALIDITY_DAYS', value: '30', reason: 'x' },
        ACTOR,
      ),
    ).rejects.toThrow('audit down');
    await expect(service.get('QUOTE_VALIDITY_DAYS')).resolves.toBe(15);
  });

  it('the same value again writes nothing', async () => {
    const { service, audit } = setup();
    await service.update(
      { key: 'CASH_DIFF_TOLERANCE_USD', value: '1', reason: 'x' },
      ACTOR,
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('invalid input is rejected before touching the database', async () => {
    const { service, repo } = setup();
    for (const input of [
      { key: 'NEW_KEY', value: '1', reason: 'x' },
      { key: 'QUOTE_VALIDITY_DAYS', value: '0', reason: 'x' },
      { key: 'QUOTE_VALIDITY_DAYS', value: '10', reason: '' },
    ]) {
      const error = (await service
        .update(input, ACTOR)
        .catch((e: unknown) => e)) as GraphQLError;
      expect(error.extensions.code).toBe('VAL-001');
    }
    expect(repo.locked).toEqual([]);
  });

  it('a key missing from the database (seed not run) is NOT_FOUND', async () => {
    const { service, repo } = setup();
    repo.rows = repo.rows.filter((r) => r.paramKey !== 'OFFLINE_MAX_TTL_HOURS');
    expect(
      (
        (await service
          .get('OFFLINE_MAX_TTL_HOURS')
          .catch((e: unknown) => e)) as GraphQLError
      ).extensions.code,
    ).toBe('NOT_FOUND');
  });

  it('a value read once at creation is not changed by a later update (RT-05)', async () => {
    const { service } = setup();
    // What a quote does: read the validity once and copy the date into its own record
    const created = new Date('2026-12-20T00:00:00Z');
    const quote = {
      validUntil: new Date(
        created.getTime() +
          (await service.get('QUOTE_VALIDITY_DAYS')) * 86_400_000,
      ),
    };
    await service.update(
      { key: 'QUOTE_VALIDITY_DAYS', value: '30', reason: 'x' },
      ACTOR,
    );
    expect(quote.validUntil.toISOString()).toBe('2027-01-04T00:00:00.000Z');
    await expect(service.get('QUOTE_VALIDITY_DAYS')).resolves.toBe(30);
  });
});
