import { InMemoryDisk } from '@nestjs/storage';
import { GraphQLError } from 'graphql';
import type { AuditActor, AuditRecorder } from '../common/audit.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import type { SourceIngestionGateway } from './source-ingestion.gateway.js';
import { TechnicalSourceService } from './technical-source.service.js';
import type { SearchHit } from './technical-source.rules.js';
import { FakeTechnicalSourceRepository } from './testing/fake-technical-source.repository.js';

const UPLOADER: AuditActor = { userId: 7n, traceId: 'trace-1' };
const PUBLISHER: AuditActor = { userId: 8n, traceId: 'trace-2' };
const PDF = Buffer.from(
  '%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
);
const KEY =
  'technical-sources/pending/0190b3a0-0000-7000-8000-000000000001.pdf';

function setup(maxBytes = 1024 * 1024) {
  const repo = new FakeTechnicalSourceRepository();
  const tx = {} as Tx;
  // Rolls the fake repository back when the transaction fails, like the database would.
  const transactions = {
    run: vi.fn(async <T>(fn: (t: Tx) => Promise<T>) => {
      const before = repo.snapshot();
      try {
        return await fn(tx);
      } catch (error) {
        repo.restore(before);
        throw error;
      }
    }),
  } as unknown as TransactionService;
  const audit = {
    record: vi.fn(() => Promise.resolve()),
  } satisfies AuditRecorder;
  /** Rank of the right reference per question: hits[i] is the rank for "Pregunta i+1" (null = not found). */
  let ranks: (number | null)[] = [];
  const gateway = {
    embeddingModel: 'embeddinggemma-300m',
    ingest: vi.fn(() => Promise.resolve()),
    search: vi.fn((question: string): Promise<SearchHit[]> => {
      const n = Number(question.replace('Pregunta ', ''));
      const rank = ranks[n - 1] ?? null;
      const results: SearchHit[] = Array.from({ length: 5 }, (_, i) => ({
        reference: rank === i + 1 ? `REF-${n}` : `OTRA-${i}`,
        productId: null,
      }));
      return Promise.resolve(results);
    }),
  } satisfies SourceIngestionGateway;
  const disk = new InMemoryDisk({
    signedUrls: {
      baseUrl: 'http://localhost:3000/files',
      keys: ['k'.repeat(32)],
    },
  });
  const service = new TechnicalSourceService(
    repo,
    transactions,
    audit,
    gateway,
    disk,
    disk,
    { maxBytes },
  );
  const setRanks = (value: (number | null)[]) => {
    ranks = value;
  };
  return { repo, audit, gateway, disk, service, setRanks };
}

/** n queries ranked 1, the rest not found. */
const hits = (n: number) =>
  Array.from({ length: 20 }, (_, i) => (i < n ? 1 : null));

const input = (values: Record<string, unknown> = {}) => ({
  fileKey: KEY,
  title: 'Catálogo Denso',
  sourceType: 'SUPPLIER_CATALOG',
  version: '2026',
  ...values,
});

async function rejection(promise: Promise<unknown>): Promise<GraphQLError> {
  const error = await promise.then(
    () => {
      throw new Error('expected a rejection');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(GraphQLError);
  return error as GraphQLError;
}

describe('TechnicalSourceService.requestUpload', () => {
  it('signs a PUT for a pending PDF key', async () => {
    const { service } = setup();
    const ticket = await service.requestUpload(PDF.length);
    expect(ticket.fileKey).toMatch(
      /^technical-sources\/pending\/[0-9a-f-]{36}\.pdf$/,
    );
    expect(ticket.method).toBe('PUT');
    expect(ticket.url).toContain('http://localhost:3000/files');
  });

  it('refuses sizes over the limit and empty files', async () => {
    const { service } = setup(100);
    await expectValidationError(
      service.requestUpload(101),
      'contentLength',
      'INVALID',
    );
    await expectValidationError(
      service.requestUpload(0),
      'contentLength',
      'INVALID',
    );
    await expectValidationError(
      service.requestUpload(null),
      'contentLength',
      'REQUIRED',
    );
  });
});

describe('TechnicalSourceService.upload', () => {
  it('stores the file, creates an inactive source with its uploader and asks for indexing', async () => {
    const { repo, disk, audit, gateway, service } = setup();
    await disk.put(KEY, PDF);
    const source = await service.upload(input(), UPLOADER);

    expect(source).toMatchObject({
      title: 'Catálogo Denso',
      sourceType: 'SUPPLIER_CATALOG',
      version: '2026',
      isActive: false,
      uploadedBy: UPLOADER.userId,
    });
    expect(source.fileUrl).toMatch(/^technical-sources\/[0-9a-f-]{36}\.pdf$/);
    expect(disk.keys()).toEqual([source.fileUrl]);
    expect(repo.sources).toHaveLength(1);
    expect(audit.record).toHaveBeenCalledWith(
      UPLOADER,
      expect.objectContaining({
        action: 'CREATE',
        entityName: 'TechnicalSource',
      }),
      expect.anything(),
    );
    expect(gateway.ingest).toHaveBeenCalledWith({
      id: source.id,
      fileKey: source.fileUrl,
    });
  });

  it.each([
    ['not a PDF', Buffer.from('PK\u0003\u0004 a zip file'), 'Formato'],
    ['empty', Buffer.alloc(0), 'vacío'],
    ['truncated', Buffer.from('%PDF-1.7\n1 0 obj\n<<'), 'incompleto'],
  ])(
    'rejects a %s file without writing and deletes it',
    async (_name, body) => {
      const { repo, disk, audit, service } = setup();
      await disk.put(KEY, body);
      await expectValidationError(
        service.upload(input(), UPLOADER),
        'file',
        'INVALID',
      );
      expect(repo.sources).toHaveLength(0);
      expect(audit.record).not.toHaveBeenCalled();
      expect(disk.keys()).toEqual([]);
    },
  );

  it('rejects a file over the limit', async () => {
    const { repo, disk, service } = setup(PDF.length - 1);
    await disk.put(KEY, PDF);
    await expectValidationError(
      service.upload(input(), UPLOADER),
      'file',
      'INVALID',
    );
    expect(repo.sources).toHaveLength(0);
  });

  it('rejects a key that was never uploaded or is outside the pending folder', async () => {
    const { service } = setup();
    await expectValidationError(
      service.upload(input(), UPLOADER),
      'fileKey',
      'INVALID',
    );
    await expectValidationError(
      service.upload(
        input({ fileKey: 'technical-sources/otra.pdf' }),
        UPLOADER,
      ),
      'fileKey',
      'INVALID',
    );
  });

  it('answers CONFLICT for an existing title and version and keeps the uploaded file', async () => {
    const { repo, disk, service } = setup();
    repo.seedSource({ title: 'Catálogo Denso', version: '2026' });
    await disk.put(KEY, PDF);
    const error = await rejection(service.upload(input(), UPLOADER));
    expect(error.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'version' },
    });
    expect(disk.keys()).toEqual([KEY]);
  });

  it('deletes the stored file when the row cannot be written', async () => {
    const { repo, disk, audit, service } = setup();
    await disk.put(KEY, PDF);
    audit.record.mockRejectedValueOnce(new Error('audit down'));
    await expect(service.upload(input(), UPLOADER)).rejects.toThrow(
      'audit down',
    );
    expect(repo.sources).toHaveLength(0);
    expect(disk.keys()).toEqual([]);
  });

  it('copies the control queries of the source it replaces', async () => {
    const { repo, disk, service } = setup();
    const old = repo.seedSource({
      isActive: true,
      controlQueriesPassed: true,
      publishedBy: 1n,
    });
    repo.seedQueries(old.id, 20);
    await disk.put(KEY, PDF);
    const source = await service.upload(
      input({ replacesSourceId: old.id, version: '2027' }),
      UPLOADER,
    );
    expect(source.replacesSourceId).toBe(old.id);
    expect(await repo.controlQueries(source.id)).toHaveLength(20);
  });

  it('refuses to replace a source twice', async () => {
    const { repo, disk, service } = setup();
    const old = repo.seedSource();
    repo.seedSource({ replacesSourceId: old.id, version: '2' });
    await disk.put(KEY, PDF);
    const error = await rejection(
      service.upload(
        input({ replacesSourceId: old.id, version: '3' }),
        UPLOADER,
      ),
    );
    expect(error.extensions).toMatchObject({
      code: 'CONFLICT',
      details: { field: 'replacesSourceId' },
    });
  });
});

describe('TechnicalSourceService.runControlQueries', () => {
  it('stores one row per query with hit rank, passed and the batch id', async () => {
    const { repo, service, setRanks } = setup();
    const source = repo.seedSource();
    repo.seedQueries(source.id, 20);
    setRanks([3, 4, ...hits(18).slice(2)]);

    const result = await service.runControlQueries(source.id);
    expect(result.total).toBe(20);
    expect(result.embeddingModel).toBe('embeddinggemma-300m');
    expect(result.runs.every((r) => r.runBatchId === result.runBatchId)).toBe(
      true,
    );
    expect(result.runs[0]).toMatchObject({ hitRank: 3, passed: true });
    expect(result.runs[1]).toMatchObject({ hitRank: 4, passed: false });
    expect(repo.allRuns).toHaveLength(20);
  });

  it.each([19, 21])(
    'refuses a source with %i control queries',
    async (count) => {
      const { repo, service } = setup();
      const source = repo.seedSource();
      repo.seedQueries(source.id, count);
      const error = await rejection(service.runControlQueries(source.id));
      expect(error.extensions).toMatchObject({
        code: 'CONFLICT',
        details: { field: 'controlQueries' },
      });
      expect(repo.allRuns).toHaveLength(0);
    },
  );
});

describe('TechnicalSourceService.publish', () => {
  async function ranSource(passing: number) {
    const ctx = setup();
    const source = ctx.repo.seedSource();
    ctx.repo.seedQueries(source.id, 20);
    ctx.setRanks(hits(passing));
    await ctx.service.runControlQueries(source.id);
    return { ...ctx, source };
  }

  it('does not publish with 17 of 20', async () => {
    const { repo, service, source } = await ranSource(17);
    const error = await rejection(service.publish(source.id, PUBLISHER));
    expect(error.extensions).toMatchObject({ code: 'CONFLICT' });
    expect((await repo.findById(source.id))?.isActive).toBe(false);
  });

  it('publishes with 18 of 20 and records who and when', async () => {
    const { audit, service, source } = await ranSource(18);
    const published = await service.publish(source.id, PUBLISHER);
    expect(published).toMatchObject({
      isActive: true,
      controlQueriesPassed: true,
      publishedBy: PUBLISHER.userId,
    });
    expect(published.publishedAt).toBeInstanceOf(Date);
    expect(audit.record).toHaveBeenCalledWith(
      PUBLISHER,
      expect.objectContaining({
        action: 'PUBLISH',
        entityPublicId: source.publicId,
      }),
      expect.anything(),
    );
  });

  it('judges only the newest run', async () => {
    const { service, source, setRanks } = await ranSource(20);
    setRanks(hits(10));
    await service.runControlQueries(source.id);
    await expect(service.publish(source.id, PUBLISHER)).rejects.toBeInstanceOf(
      GraphQLError,
    );
  });

  it('refuses a source without runs and an already published one', async () => {
    const { repo, service, source } = await ranSource(20);
    const fresh = repo.seedSource({ version: '9' });
    await expect(service.publish(fresh.id, PUBLISHER)).rejects.toBeInstanceOf(
      GraphQLError,
    );
    await service.publish(source.id, PUBLISHER);
    const error = await rejection(service.publish(source.id, PUBLISHER));
    expect(error.extensions).toMatchObject({ code: 'CONFLICT' });
  });

  it('retires the replaced source and its fragments, keeping the row', async () => {
    const ctx = setup();
    const old = ctx.repo.seedSource({
      isActive: true,
      controlQueriesPassed: true,
      publishedBy: 1n,
    });
    ctx.repo.seedChunks(old.id, 3);
    const next = ctx.repo.seedSource({
      replacesSourceId: old.id,
      version: '2',
    });
    ctx.repo.seedChunks(next.id, 2);
    ctx.repo.seedQueries(next.id, 20);
    ctx.setRanks(hits(20));
    await ctx.service.runControlQueries(next.id);

    await ctx.service.publish(next.id, PUBLISHER);
    const retired = await ctx.repo.findById(old.id);
    expect(retired).toMatchObject({ isActive: false });
    expect(retired?.retiredAt).toBeInstanceOf(Date);
    expect(
      ctx.repo.chunks.filter(
        (c) => c.technicalSourceId === old.id && c.isActive,
      ),
    ).toHaveLength(0);
    expect(
      ctx.repo.chunks.filter(
        (c) => c.technicalSourceId === next.id && c.isActive,
      ),
    ).toHaveLength(2);
    expect(ctx.audit.record).toHaveBeenCalledWith(
      PUBLISHER,
      expect.objectContaining({
        action: 'UPDATE',
        entityPublicId: old.publicId,
      }),
      expect.anything(),
    );
  });

  it('rolls the publication back when the audit log fails', async () => {
    const ctx = setup();
    const old = ctx.repo.seedSource({
      isActive: true,
      controlQueriesPassed: true,
      publishedBy: 1n,
    });
    ctx.repo.seedChunks(old.id, 1);
    const next = ctx.repo.seedSource({
      replacesSourceId: old.id,
      version: '2',
    });
    ctx.repo.seedQueries(next.id, 20);
    ctx.setRanks(hits(20));
    await ctx.service.runControlQueries(next.id);
    ctx.audit.record.mockRejectedValueOnce(new Error('audit down'));

    await expect(ctx.service.publish(next.id, PUBLISHER)).rejects.toThrow(
      'audit down',
    );
    expect((await ctx.repo.findById(next.id))?.isActive).toBe(false);
    expect((await ctx.repo.findById(old.id))?.isActive).toBe(true);
    expect(ctx.repo.chunks.every((c) => c.isActive)).toBe(true);
  });

  it('refuses a retired source', async () => {
    const { repo, service } = setup();
    const retired = repo.seedSource({ retiredAt: new Date() });
    const error = await rejection(service.publish(retired.id, PUBLISHER));
    expect(error.extensions).toMatchObject({ code: 'CONFLICT' });
  });
});
