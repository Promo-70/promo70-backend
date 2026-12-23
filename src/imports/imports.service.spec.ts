import { InMemoryDisk } from '@nestjs/storage';
import { GraphQLError } from 'graphql';
import type { AuditActor, AuditRecorder } from '../common/audit.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import { ImportsService } from './imports.service.js';
import {
  RowCheck,
  duplicates,
  type CsvRecord,
  type ImportSummary,
} from './imports.rules.js';
import type { ImportStrategy } from './strategies/import-strategy.js';
import { FakeImportsRepository } from './testing/fake-imports.repository.js';

const UPLOADER: AuditActor = { userId: 7n, traceId: 't-1' };
const APPROVER: AuditActor = { userId: 8n, traceId: 't-2' };
const KEY = 'imports/pending/0190b3a0-0000-7000-8000-000000000001.csv';

interface Item {
  row: number;
  key: string;
  qty: number;
  exists: boolean;
}

/** A tiny PRODUCTS-like strategy over an in-memory table, to test the service flow alone. */
function fakeStrategy(table: Map<string, number>) {
  let failOn: string | null = null;
  const strategy: ImportStrategy<Set<string>, Item> = {
    type: 'PRODUCTS',
    permission: 'imports.products.create',
    columns: [
      { name: 'key', required: true, description: '' },
      { name: 'qty', required: true, description: '' },
    ],
    example: { key: 'A', qty: '1' },
    load: () => Promise.resolve(new Set(table.keys())),
    validateRow(record: CsvRecord, existing: Set<string>) {
      const check = new RowCheck(record);
      const key = check.text('key', 10, true);
      const qty = check.decimal('qty', 0, true);
      if (check.errors.length || !key || !qty) return { errors: check.errors };
      return {
        errors: [],
        item: {
          row: record.row,
          key,
          qty: Number(qty),
          exists: existing.has(key),
        },
      };
    },
    crossRowErrors: (items) =>
      duplicates(
        items,
        (i) => i.key,
        (i) => i.row,
        'key',
      ),
    plan: (items) => ({
      Thing: {
        create: items.filter((i) => !i.exists).length,
        update: items.filter((i) => i.exists).length,
      },
    }),
    apply(items) {
      const summary: ImportSummary = { Thing: { create: 0, update: 0 } };
      for (const i of items) {
        if (i.key === failOn) throw new Error('row write failed');
        summary.Thing[table.has(i.key) ? 'update' : 'create']++;
        table.set(i.key, i.qty);
      }
      return Promise.resolve(summary);
    },
  };
  return { strategy, failWhenWriting: (key: string) => (failOn = key) };
}

function setup(maxRows = 100) {
  const repo = new FakeImportsRepository();
  const table = new Map<string, number>([['OLD', 1]]);
  const { strategy, failWhenWriting } = fakeStrategy(table);
  const transactions = {
    run: vi.fn(async <T>(fn: (t: Tx) => Promise<T>) => {
      const before = repo.snapshot();
      const rows = new Map(table);
      try {
        return await fn({} as Tx);
      } catch (error) {
        repo.restore(before);
        table.clear();
        rows.forEach((v, k) => table.set(k, v));
        throw error;
      }
    }),
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  const parameters = {
    get: vi.fn(() => Promise.resolve(maxRows)),
  } as unknown as SystemParameterService;
  const disk = new InMemoryDisk({
    signedUrls: { baseUrl: 'http://localhost/files', keys: ['k'.repeat(32)] },
  });
  const service = new ImportsService(
    repo,
    [strategy as ImportStrategy],
    transactions,
    audit,
    parameters,
    {} as PrismaService,
    disk,
    disk,
    { maxBytes: 1024, transactionTimeoutMs: 60_000 },
  );
  const upload = async (csv: string, key = KEY) => {
    await disk.put(key, Buffer.from(csv));
    return service.create(
      { importType: 'PRODUCTS', fileKey: key },
      UPLOADER,
      () => true,
    );
  };
  return { repo, table, audit, disk, service, upload, failWhenWriting };
}

describe('ImportsService.create', () => {
  it('rejects with every error by row and field and writes nothing', async () => {
    const { table, upload, audit } = setup();
    const batch = await upload('key,qty\nA,x\n,2\nB,3\nB,4\n');
    expect(batch.status).toBe('REJECTED');
    expect(batch.totalRows).toBe(4);
    expect(batch.errorRows).toBe(3);
    expect(batch.errorReport).toEqual([
      { row: 2, field: 'qty', reason: 'INVALID' },
      { row: 3, field: 'key', reason: 'REQUIRED' },
      { row: 5, field: 'key', reason: 'DUPLICATE' },
    ]);
    expect([...table.keys()]).toEqual(['OLD']);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('leaves a valid file READY with exact create and update counts', async () => {
    const { upload, disk } = setup();
    const batch = await upload('key,qty\nA,1\nOLD,5\nB,2\n');
    expect(batch).toMatchObject({
      status: 'READY',
      totalRows: 3,
      errorRows: 0,
      errorReport: null,
    });
    expect(batch.summary).toEqual({ Thing: { create: 2, update: 1 } });
    expect(batch.fileUrl).toMatch(/^imports\/[0-9a-f-]{36}\.csv$/);
    expect(disk.keys()).toEqual([batch.fileUrl]);
  });

  it('rejects unreadable files, a missing header column and too many rows', async () => {
    const { upload } = setup(2);
    expect((await upload('key,qty\n"abierto\n')).errorReport).toEqual([
      { row: 2, field: 'file', reason: 'INVALID' },
    ]);
    expect((await upload('key\nA\n')).errorReport).toEqual([
      { row: 1, field: 'qty', reason: 'REQUIRED' },
    ]);
    expect((await upload('key,qty\nA,1\nB,1\nC,1\n')).errorReport).toEqual([
      { row: 1, field: 'file', reason: 'TOO_LONG' },
    ]);
    expect((await upload('key,qty\n')).errorReport).toEqual([
      { row: 1, field: 'file', reason: 'REQUIRED' },
    ]);
  });

  it('needs the permission of the type and a pending key', async () => {
    const { service, disk } = setup();
    await disk.put(KEY, Buffer.from('key,qty\nA,1\n'));
    const forbidden = await service
      .create({ importType: 'PRODUCTS', fileKey: KEY }, UPLOADER, () => false)
      .catch((e: GraphQLError) => e);
    expect((forbidden as GraphQLError).extensions.code).toBe('FORBIDDEN');
    await expectValidationError(
      service.create(
        { importType: 'NOPE', fileKey: KEY },
        UPLOADER,
        () => true,
      ),
      'importType',
      'INVALID',
    );
    await expectValidationError(
      service.create(
        { importType: 'PRODUCTS', fileKey: 'imports/otro.csv' },
        UPLOADER,
        () => true,
      ),
      'fileKey',
      'INVALID',
    );
  });
});

describe('ImportsService.approve', () => {
  it('imports a READY batch in one transaction and audits approval and import', async () => {
    const { table, upload, service, audit } = setup();
    const batch = await upload('key,qty\nA,1\nOLD,5\n');
    const imported = await service.approve(
      batch.id,
      'Revisado',
      APPROVER,
      () => true,
    );
    expect(imported).toMatchObject({
      status: 'IMPORTED',
      approvedBy: APPROVER.userId,
    });
    expect(imported.importedAt).toBeInstanceOf(Date);
    expect(imported.summary).toEqual({ Thing: { create: 1, update: 1 } });
    expect(Object.fromEntries(table)).toEqual({ OLD: 5, A: 1 });
    expect(audit.record.mock.calls.map((c) => (c as unknown[])[1])).toEqual([
      expect.objectContaining({
        action: 'APPROVE',
        entityName: 'ImportBatch',
        reason: 'Revisado',
      }),
      expect.objectContaining({ action: 'IMPORT', entityName: 'ImportBatch' }),
    ]);
  });

  it('approving needs a reason (RN-18); nothing is imported without it', async () => {
    const { table, repo, upload, service, audit } = setup();
    const batch = await upload('key,qty\nA,1\n');
    await expectValidationError(
      service.approve(batch.id, '  ', APPROVER, () => true),
      'reason',
      'REQUIRED',
    );
    expect(Object.fromEntries(table)).toEqual({ OLD: 1 });
    expect((await repo.findById(batch.id))?.status).toBe('READY');
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('approves only from READY', async () => {
    const { upload, service } = setup();
    const rejected = await upload('key,qty\nA,x\n');
    const error = await service
      .approve(rejected.id, 'Revisado', APPROVER, () => true)
      .catch((e: GraphQLError) => e);
    expect((error as GraphQLError).extensions.code).toBe('CONFLICT');
  });

  it('writes nothing when a row fails during the import', async () => {
    const { table, repo, upload, service, failWhenWriting } = setup();
    const batch = await upload('key,qty\nA,1\nB,2\n');
    failWhenWriting('B');
    await expect(
      service.approve(batch.id, 'Revisado', APPROVER, () => true),
    ).rejects.toThrow('row write failed');
    expect(Object.fromEntries(table)).toEqual({ OLD: 1 });
    expect((await repo.findById(batch.id))?.status).toBe('READY');
  });

  it('refuses a file already imported, so importing twice does not duplicate', async () => {
    const { upload, service } = setup();
    const first = await upload('key,qty\nA,1\n');
    await service.approve(first.id, 'Revisado', APPROVER, () => true);
    const again = await upload(
      'key,qty\nA,1\n',
      'imports/pending/0190b3a0-0000-7000-8000-000000000002.csv',
    ).catch((e: GraphQLError) => e);
    expect((again as GraphQLError).extensions.code).toBe('CONFLICT');
  });
});

describe('ImportsService.reject and template', () => {
  it('rejects a READY batch with a reason', async () => {
    const { upload, service, audit } = setup();
    const batch = await upload('key,qty\nA,1\n');
    await expectValidationError(
      service.reject(batch.id, ' ', APPROVER),
      'reason',
      'REQUIRED',
    );
    expect(
      (await service.reject(batch.id, 'Precios viejos', APPROVER)).status,
    ).toBe('REJECTED');
    expect(audit.record).toHaveBeenCalledWith(
      APPROVER,
      expect.objectContaining({ action: 'REJECT', reason: 'Precios viejos' }),
      expect.anything(),
    );
  });

  it('serves the template with the header and an example row', () => {
    const { service } = setup();
    expect(service.template('products')).toMatchObject({
      importType: 'PRODUCTS',
      csv: 'key,qty\r\nA,1\r\n',
    });
  });
});
