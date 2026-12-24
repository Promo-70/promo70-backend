import { describe, expect, it, vi } from 'vitest';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { PosService } from './pos.service.js';
import { FakePosRepository } from './testing/fake-pos.repository.js';

describe('PosService (AF-05)', () => {
  const admin: AuditActor = { userId: 1n, traceId: 't-admin' };
  const cashier: AuditActor = { userId: 10n, traceId: 't-cash' };
  const other: AuditActor = { userId: 11n, traceId: 't-other' };

  function makeService() {
    const repo = new FakePosRepository();
    const transactions = {
      run: vi.fn(async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> =>
        fn({} as Tx),
      ),
    } as unknown as TransactionService;
    const audits: AuditEntry[] = [];
    const audit: AuditRecorder = {
      record: vi.fn(async (_a, e) => {
        audits.push(e);
      }),
    };
    const service = new PosService(repo, transactions, audit);
    service.now = () => new Date('2026-12-23T08:30:00Z');
    return { service, repo, audits };
  }

  it('creates an audited POS with an upper-case code on an active warehouse', async () => {
    const { service, audits } = makeService();
    const pos = await service.create(
      { code: ' caja-01 ', name: 'Caja principal', warehouseId: 1n },
      admin,
    );
    expect(pos).toMatchObject({ code: 'CAJA-01', isActive: true });
    expect(audits[0]).toMatchObject({ action: 'CREATE', entityName: 'POS' });

    await expect(
      service.create({ code: 'CAJA 02', name: 'x', warehouseId: 1n }, admin),
    ).rejects.toMatchObject({
      extensions: { code: 'VAL-001', details: { field: 'code' } },
    });
    await expect(
      service.create({ code: 'CAJA-02', name: 'x', warehouseId: 99n }, admin),
    ).rejects.toMatchObject({
      extensions: { details: { field: 'warehouseId', reason: 'INVALID' } },
    });
  });

  it('opens one session per POS and per cashier; reopening the own OPEN session returns it', async () => {
    const { service, repo, audits } = makeService();
    const pos1 = await service.create(
      { code: 'CAJA-01', name: 'Caja 1', warehouseId: 1n },
      admin,
    );
    const pos2 = await service.create(
      { code: 'CAJA-02', name: 'Caja 2', warehouseId: 1n },
      admin,
    );

    const session = await service.openSession(
      { posPublicId: pos1.publicId },
      cashier,
    );
    expect(session).toMatchObject({ status: 'OPEN', cashierId: 10n });
    expect(repo.locked).toContain(pos1.id);
    expect(audits.at(-1)).toMatchObject({
      action: 'CREATE',
      entityName: 'POSSession',
    });

    const again = await service.openSession(
      { posPublicId: pos1.publicId },
      cashier,
    );
    expect(again.id).toBe(session.id);
    expect(repo.sessions).toHaveLength(1);

    await expect(
      service.openSession({ posPublicId: pos1.publicId }, other),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'posPublicId' } },
    });
    await expect(
      service.openSession({ posPublicId: pos2.publicId }, cashier),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    expect((await service.myOpenSession(cashier))?.id).toBe(session.id);
    expect(await service.myOpenSession(other)).toBeNull();

    // Once closed, the POS can be opened again.
    repo.sessions[0].status = 'CLOSED_MATCHED';
    const next = await service.openSession(
      { posPublicId: pos1.publicId },
      other,
    );
    expect(next.cashierId).toBe(11n);
  });

  it('refuses inactive or unknown POS', async () => {
    const { service } = makeService();
    const pos = await service.create(
      { code: 'CAJA-01', name: 'Caja 1', warehouseId: 1n },
      admin,
    );
    await service.update(pos.publicId, { isActive: false }, admin);
    await expect(
      service.openSession({ posPublicId: pos.publicId }, cashier),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
    await expect(
      service.openSession(
        { posPublicId: '0195a000-0000-7000-8000-00000000ffff' },
        cashier,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });
    await expect(
      service.openSession({ posPublicId: 'nope' }, cashier),
    ).rejects.toMatchObject({ extensions: { code: 'VAL-001' } });
  });

  it('keeps the warehouse and the active flag of a POS with a running session', async () => {
    const { service, audits } = makeService();
    const pos = await service.create(
      { code: 'CAJA-01', name: 'Caja 1', warehouseId: 1n },
      admin,
    );
    await service.openSession({ posPublicId: pos.publicId }, cashier);
    await expect(
      service.update(pos.publicId, { warehouseId: 2n }, admin),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'warehouseId' } },
    });
    await expect(
      service.update(pos.publicId, { isActive: false }, admin),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'isActive' } },
    });
    const renamed = await service.update(
      pos.publicId,
      { name: 'Caja frente' },
      admin,
    );
    expect(renamed.name).toBe('Caja frente');
    expect(audits.at(-1)).toMatchObject({
      action: 'UPDATE',
      oldValues: { name: 'Caja 1' },
      newValues: { name: 'Caja frente' },
    });
  });

  it('filters sessions by POS, cashier and status', async () => {
    const { service, repo } = makeService();
    const pos = await service.create(
      { code: 'CAJA-01', name: 'Caja 1', warehouseId: 1n },
      admin,
    );
    await service.openSession({ posPublicId: pos.publicId }, cashier);
    repo.sessions[0].status = 'CLOSED_MATCHED';
    await service.openSession({ posPublicId: pos.publicId }, other);

    expect(await service.sessions({ cashierId: 11n })).toHaveLength(1);
    expect(await service.sessions({ status: 'open' })).toHaveLength(1);
    expect(await service.sessions({ posPublicId: pos.publicId })).toHaveLength(
      2,
    );
    expect(
      await service.sessions({
        posPublicId: '0195a000-0000-7000-8000-00000000ffff',
      }),
    ).toEqual([]);
    await expect(service.sessions({ status: 'BOGUS' })).rejects.toMatchObject({
      extensions: { details: { field: 'status' } },
    });
  });

  it("lists only the caller's own sessions without cashclosing.report.read", async () => {
    const { service } = makeService();
    const pos = await service.create(
      { code: 'CAJA-01', name: 'Caja 1', warehouseId: 1n },
      admin,
    );
    const pos2 = await service.create(
      { code: 'CAJA-02', name: 'Caja 2', warehouseId: 1n },
      admin,
    );
    await service.openSession({ posPublicId: pos.publicId }, cashier);
    await service.openSession({ posPublicId: pos2.publicId }, other);

    const asCashier = { userId: cashier.userId, canReadAll: false };
    const own = await service.sessions(null, 0, 50, asCashier);
    expect(own.map((s) => s.cashierId)).toEqual([cashier.userId]);
    expect(
      await service.sessions({ cashierId: other.userId }, 0, 50, asCashier),
    ).toEqual([]);
    expect(
      await service.sessions({ posPublicId: pos2.publicId }, 0, 50, asCashier),
    ).toEqual([]);

    const asManager = { userId: admin.userId, canReadAll: true };
    expect(await service.sessions(null, 0, 50, asManager)).toHaveLength(2);
  });
});
