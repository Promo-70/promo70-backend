import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AssistantUnavailableError,
  type AssistantGateway,
  type ProcedureAssistantGatewayRequest,
} from '../assistant/assistant.gateway.js';
import { Prisma } from '../generated/prisma/client.js';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import {
  isProcedureVersionConflict,
  ProcedureService,
} from './procedure.service.js';
import { FakeProcedureRepository } from './testing/fake-procedure.repository.js';

describe('ProcedureService (TH-01)', () => {
  let repo: FakeProcedureRepository;
  let gateway: {
    query: ReturnType<typeof vi.fn>;
    queryProcedures: ReturnType<typeof vi.fn>;
  };
  let service: ProcedureService;
  let i18n: I18nContext;

  const VENDOR_USER_ID = 10n;
  const MANAGER_USER_ID = 20n;
  const ROLE_VENDEDOR = 2n;
  const ROLE_CAJERO = 3n;

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  beforeEach(() => {
    repo = new FakeProcedureRepository();
    repo.userRoles.set(VENDOR_USER_ID, [ROLE_VENDEDOR]);
    repo.userRoles.set(MANAGER_USER_ID, []);

    repo.documents = [
      {
        id: 1n,
        publicId: '01950000-0000-7000-8000-000000000001',
        code: 'PROC-VEN-01',
        title: 'Guía de cotizaciones',
        docType: 'OPERATIONAL_PROCEDURE',
        contentMarkdown: '# Cotizaciones\nPaso 1: confirmar vehículo.',
        version: '1.2',
        publishedByName: 'Ana Gerente',
        publishedAt: new Date('2026-12-10T10:00:00Z'),
        isCurrent: true,
        roleIds: [ROLE_VENDEDOR],
      },
      {
        id: 2n,
        publicId: '01950000-0000-7000-8000-000000000002',
        code: 'PROC-CAJ-01',
        title: 'Cierre de caja',
        docType: 'OPERATIONAL_PROCEDURE',
        contentMarkdown: '# Arqueo\nSolo personal de caja.',
        version: '2.0',
        publishedByName: 'Ana Gerente',
        publishedAt: new Date('2026-12-11T10:00:00Z'),
        isCurrent: true,
        roleIds: [ROLE_CAJERO],
      },
      {
        id: 3n,
        publicId: '01950000-0000-7000-8000-000000000003',
        code: 'PROC-VEN-01',
        title: 'Guía de cotizaciones (obsoleta)',
        docType: 'OPERATIONAL_PROCEDURE',
        contentMarkdown: '# Versión vieja',
        version: '1.0',
        publishedByName: 'Ana Gerente',
        publishedAt: new Date('2026-11-01T10:00:00Z'),
        isCurrent: false,
        roleIds: [ROLE_VENDEDOR],
      },
      {
        id: 4n,
        publicId: '01950000-0000-7000-8000-000000000004',
        code: 'PROC-INT-01',
        title: 'Política interna sin roles asignados',
        docType: 'TRAINING_MATERIAL',
        contentMarkdown: '# Solo gerencia',
        version: '1.0',
        publishedByName: 'Ana Gerente',
        publishedAt: new Date('2026-12-12T10:00:00Z'),
        isCurrent: true,
        roleIds: [],
      },
    ];

    repo.chunks = [
      {
        publicId: 'chunk-ven-1',
        procedureDocumentId: 1n,
        isActive: true,
        page: 1,
        section: 'Paso 1',
      },
      {
        publicId: 'chunk-caj-1',
        procedureDocumentId: 2n,
        isActive: true,
        page: 3,
        section: 'Arqueo',
      },
    ];

    gateway = { query: vi.fn(), queryProcedures: vi.fn() };
    service = new ProcedureService(
      repo,
      gateway as unknown as AssistantGateway,
    );
  });

  it('lists only current documents authorized for the user roles (hiding restricted, obsolete, and unassigned docs)', async () => {
    const vendorDocs = await service.list(VENDOR_USER_ID, false);
    expect(vendorDocs.map((d) => d.code)).toEqual(['PROC-VEN-01']);
    expect(vendorDocs[0]).toMatchObject({
      version: '1.2',
      publishedByName: 'Ana Gerente',
    });

    // Manager (procedures.document.manage) sees all current docs, including unassigned, but never isCurrent=false
    const managerDocs = await service.list(MANAGER_USER_ID, true);
    expect(managerDocs.map((d) => d.id)).toEqual([4n, 2n, 1n]);
  });

  it('returns NOT_FOUND for restricted, non-current, or nonexistent documents in detail()', async () => {
    const allowed = await service.detail(VENDOR_USER_ID, false, 1n);
    expect(allowed.contentMarkdown).toContain('Paso 1');

    for (const deniedId of [2n, 3n, 4n, 999n]) {
      const err = await service
        .detail(VENDOR_USER_ID, false, deniedId)
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(GraphQLError);
      expect((err as GraphQLError).extensions.code).toBe('NOT_FOUND');
    }
  });

  const VEN_DOC_PUBLIC_ID = '01950000-0000-7000-8000-000000000001';
  const ask = (traceId: string) =>
    i18n.run('es', () =>
      service.askAssistant({
        userId: VENDOR_USER_ID,
        canManage: false,
        text: '¿Cómo hago una cotización?',
        locale: 'es',
        traceId,
      }),
    );

  it('sends the mandatory allowlist to queryProcedures and answers when every citation is authorized', async () => {
    gateway.queryProcedures.mockResolvedValueOnce({
      status: 'ANSWER',
      interpretation: { topic: 'cotizacion' },
      answer: 'Confirma primero el vehículo del cliente.',
      citations: [
        { knowledgeChunkPublicId: 'chunk-ven-1', page: 1, section: 'Paso 1' },
      ],
      appliedProcedureDocumentIds: [VEN_DOC_PUBLIC_ID],
    });

    const result = await ask('trace-th01');

    expect(gateway.query).not.toHaveBeenCalled();
    const req = gateway.queryProcedures.mock
      .calls[0][0] as ProcedureAssistantGatewayRequest;
    expect(req.allowedProcedureDocumentIds).toEqual([VEN_DOC_PUBLIC_ID]);

    expect(result.status).toBe('ANSWER');
    expect(result.answer).toBe('Confirma primero el vehículo del cliente.');
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0]).toMatchObject({
      code: 'PROC-VEN-01',
      version: '1.2',
      section: 'Paso 1',
      page: 1,
    });
    expect(repo.recordedQueries).toHaveLength(1);
    expect(repo.recordedQueries[0]).toMatchObject({
      userId: VENDOR_USER_ID,
      status: 'ANSWER',
      traceId: 'trace-th01',
    });
  });

  it('abstains without the answer text when any citation fails revalidation, even if another survives', async () => {
    gateway.queryProcedures.mockResolvedValueOnce({
      status: 'ANSWER',
      interpretation: {},
      answer: 'Texto que mezcla la guía de ventas con el arqueo de caja.',
      citations: [
        { knowledgeChunkPublicId: 'chunk-ven-1', page: 1, section: 'Paso 1' },
        { knowledgeChunkPublicId: 'chunk-caj-1', page: 3, section: 'Arqueo' },
      ],
      appliedProcedureDocumentIds: [VEN_DOC_PUBLIC_ID],
    });

    const result = await ask('trace-mixed');

    expect(result.status).toBe('ABSTAIN');
    expect(result.answer).toBeNull();
    expect(result.citations).toEqual([]);
    expect(result.message).toContain('No hay información');
    expect(repo.recordedQueries[0]).toMatchObject({ status: 'ABSTAIN' });
  });

  it('abstains when the gateway does not confirm it applied the allowlist, or applied a wider one', async () => {
    const base = {
      status: 'ANSWER' as const,
      interpretation: {},
      answer: 'Confirma primero el vehículo del cliente.',
      citations: [
        { knowledgeChunkPublicId: 'chunk-ven-1', page: 1, section: 'Paso 1' },
      ],
    };
    gateway.queryProcedures.mockResolvedValueOnce({ ...base });
    gateway.queryProcedures.mockResolvedValueOnce({
      ...base,
      appliedProcedureDocumentIds: [
        VEN_DOC_PUBLIC_ID,
        '01950000-0000-7000-8000-000000000002',
      ],
    });

    const missing = await ask('trace-no-scope');
    const wider = await ask('trace-wider-scope');

    for (const result of [missing, wider]) {
      expect(result.status).toBe('ABSTAIN');
      expect(result.answer).toBeNull();
      expect(result.citations).toEqual([]);
    }
  });

  it('downgrades to ABSTAIN if gateway only cites restricted chunks, and returns FALLBACK when gateway is unavailable', async () => {
    gateway.queryProcedures.mockResolvedValueOnce({
      status: 'ANSWER',
      interpretation: {},
      answer: 'Información restringida',
      citations: [
        { knowledgeChunkPublicId: 'chunk-caj-1', page: 3, section: 'Arqueo' },
      ],
      appliedProcedureDocumentIds: [VEN_DOC_PUBLIC_ID],
    });

    const abstained = await ask('trace-abstain');
    expect(abstained.status).toBe('ABSTAIN');
    expect(abstained.citations).toEqual([]);
    expect(abstained.answer).toBeNull();
    expect(abstained.message).toContain('No hay información');

    gateway.queryProcedures.mockRejectedValueOnce(
      new AssistantUnavailableError(),
    );
    const fallback = await ask('trace-fallback');
    expect(fallback.status).toBe('FALLBACK');
    expect(fallback.citations).toEqual([]);
  });

  describe('TH-02 publication, replacement, indexing, and supervised practices', () => {
    const managerActor = { userId: MANAGER_USER_ID, traceId: 'trace-th02' };

    it('replaces a document leaving only one current version, inherits roles when omitted, and audits PUBLISH', async () => {
      const indexing = {
        index: vi.fn().mockResolvedValue(undefined),
        retire: vi.fn().mockResolvedValue(undefined),
      };
      const svc = new ProcedureService(
        repo,
        gateway as unknown as AssistantGateway,
        indexing,
      );

      const v2 = await svc.publishDocument(managerActor, {
        code: 'PROC-VEN-01',
        title: 'Guía de cotizaciones v2',
        docType: 'OPERATIONAL_PROCEDURE',
        contentMarkdown: '# Cotizaciones v2',
        version: '2.0',
        replacesDocumentId: 1n,
      });

      expect(v2.isCurrent).toBe(true);
      expect(v2.replacesDocumentId).toBe(1n);
      expect(v2.roleCodes).toEqual(['VENDEDOR']); // inherited from doc 1

      // Previous version is retired and its chunk deactivated
      expect(repo.documents.find((d) => d.id === 1n)?.isCurrent).toBe(false);
      expect(
        repo.chunks.find((c) => c.publicId === 'chunk-ven-1')?.isActive,
      ).toBe(false);

      // Only 1 current version exists for PROC-VEN-01
      const currentDocs = repo.documents.filter(
        (d) => d.code === 'PROC-VEN-01' && d.isCurrent,
      );
      expect(currentDocs).toHaveLength(1);

      expect(repo.audits).toContainEqual(
        expect.objectContaining({
          actor: managerActor,
          entry: expect.objectContaining({
            action: 'PUBLISH',
            entityName: 'ProcedureDocument',
          }),
        }),
      );
      expect(indexing.retire).toHaveBeenCalledWith(
        '01950000-0000-7000-8000-000000000001',
      );
      expect(indexing.index).toHaveBeenCalledWith(v2.publicId);
    });

    it('rejects duplicate (code, version), unknown roleCodes, and mismatched replacement code', async () => {
      // Duplicate version
      const dupErr = await service
        .publishDocument(managerActor, {
          code: 'PROC-VEN-01',
          title: 'Dup',
          docType: 'OPERATIONAL_PROCEDURE',
          contentMarkdown: '# Dup',
          version: '1.2',
        })
        .catch((e: unknown) => e);
      expect(dupErr).toBeInstanceOf(GraphQLError);
      expect((dupErr as GraphQLError).extensions.code).toBe('CONFLICT');

      // Unknown role code
      const roleErr = await service
        .publishDocument(managerActor, {
          code: 'PROC-NEW-01',
          title: 'New',
          docType: 'OPERATIONAL_PROCEDURE',
          contentMarkdown: '# New',
          version: '1.0',
          roleCodes: ['NO_EXISTE'],
        })
        .catch((e: unknown) => e);
      expect(roleErr).toBeInstanceOf(GraphQLError);
      expect((roleErr as GraphQLError).extensions.code).toBe('VAL-001');

      // Mismatched code on replacesDocumentId
      const mismatchErr = await service
        .publishDocument(managerActor, {
          code: 'OTRO-COD',
          title: 'Mismatch',
          docType: 'OPERATIONAL_PROCEDURE',
          contentMarkdown: '# Mismatch',
          version: '2.0',
          replacesDocumentId: 1n,
        })
        .catch((e: unknown) => e);
      expect(mismatchErr).toBeInstanceOf(GraphQLError);
      expect((mismatchErr as GraphQLError).extensions.code).toBe('VAL-001');
    });

    it('does not roll back publication when indexing gateway fails (RT-07)', async () => {
      const failingIndexing = {
        index: vi.fn().mockRejectedValue(new Error('AI indexer offline')),
        retire: vi.fn().mockResolvedValue(undefined),
      };
      const svc = new ProcedureService(
        repo,
        gateway as unknown as AssistantGateway,
        failingIndexing,
      );

      const published = await svc.publishDocument(managerActor, {
        code: 'PROC-NOIDX-01',
        title: 'Guía sin indexador',
        docType: 'TRAINING_MATERIAL',
        contentMarkdown: '# Contenido',
        version: '1.0',
        roleCodes: ['VENDEDOR'],
      });

      expect(published.code).toBe('PROC-NOIDX-01');
      expect(
        repo.documents.some((d) => d.code === 'PROC-NOIDX-01' && d.isCurrent),
      ).toBe(true);
    });

    it('maps a unique-index race on publish to a translated CONFLICT on version', async () => {
      repo.createPublishedDocument = vi.fn().mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique', {
          code: 'P2002',
          clientVersion: 'test',
          meta: {
            modelName: 'ProcedureDocument',
            target: 'procedimiento_vigente_unico',
          },
        }),
      );

      const err = await i18n
        .run('es', () =>
          service.publishDocument(managerActor, {
            code: 'PROC-RACE-01',
            title: 'Primera versión',
            docType: 'OPERATIONAL_PROCEDURE',
            contentMarkdown: '# Carrera',
            version: '1.0',
          }),
        )
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(GraphQLError);
      expect((err as GraphQLError).extensions).toMatchObject({
        code: 'CONFLICT',
        details: { field: 'version' },
      });
      expect((err as GraphQLError).message).toContain('Otra publicación');
    });

    it('recognizes P2002 on either procedure index and ignores other unique violations', () => {
      const p2002 = (meta: Record<string, unknown>) =>
        new Prisma.PrismaClientKnownRequestError('unique', {
          code: 'P2002',
          clientVersion: 'test',
          meta,
        });
      expect(
        isProcedureVersionConflict(
          p2002({ target: 'procedimiento_version_unica' }),
        ),
      ).toBe(true);
      expect(
        isProcedureVersionConflict(
          p2002({ modelName: 'ProcedureDocument', target: ['code'] }),
        ),
      ).toBe(true);
      expect(
        isProcedureVersionConflict(
          p2002({ modelName: 'ProcedureDocument', target: ['public_id'] }),
        ),
      ).toBe(false);
      expect(isProcedureVersionConflict(new Error('boom'))).toBe(false);
    });

    it('records a practice once per publicId and rejects reusing it for different data', async () => {
      const input = {
        publicId: '019b2f6e-8c3a-7d41-9a2b-3c4d5e6f7a8b',
        traineeUserId: VENDOR_USER_ID,
        procedureDocumentId: 1n,
        result: 'APPROVED',
      };

      const first = await service.recordPractice(managerActor, input);
      const retry = await service.recordPractice(managerActor, input);
      expect(retry.id).toBe(first.id);
      expect(repo.practices).toHaveLength(1);
      expect(
        repo.audits.filter((a) => a.entry.entityName === 'SupervisedPractice'),
      ).toHaveLength(1);

      const mismatch = await service
        .recordPractice(managerActor, {
          ...input,
          result: 'NEEDS_REINFORCEMENT',
        })
        .catch((e: unknown) => e);
      expect((mismatch as GraphQLError).extensions).toMatchObject({
        code: 'CONFLICT',
        details: { field: 'publicId' },
      });
    });

    it('rejects a practice on a retired document version', async () => {
      const err = await i18n
        .run('es', () =>
          service.recordPractice(managerActor, {
            publicId: '019b2f6e-8c3a-7d41-9a2b-3c4d5e6f7a90',
            traineeUserId: VENDOR_USER_ID,
            procedureDocumentId: 3n,
            result: 'APPROVED',
          }),
        )
        .catch((e: unknown) => e);
      expect((err as GraphQLError).extensions).toMatchObject({
        code: 'VAL-001',
        details: { field: 'procedureDocumentId', reason: 'INVALID' },
      });
      expect((err as GraphQLError).message).toContain('retirado');
      expect(repo.practices).toHaveLength(0);
    });

    it('validates supervised practices (rejects invalid result and self-evaluation) and scopes listing by permission', async () => {
      // Invalid result
      const badRes = await service
        .recordPractice(managerActor, {
          publicId: '019b2f6e-8c3a-7d41-9a2b-3c4d5e6f7a01',
          traineeUserId: VENDOR_USER_ID,
          procedureDocumentId: 1n,
          result: 'MAYBE',
        })
        .catch((e: unknown) => e);
      expect((badRes as GraphQLError).extensions.code).toBe('VAL-001');

      // Self-evaluation rejected
      const selfErr = await service
        .recordPractice(managerActor, {
          publicId: '019b2f6e-8c3a-7d41-9a2b-3c4d5e6f7a02',
          traineeUserId: MANAGER_USER_ID,
          procedureDocumentId: 1n,
          result: 'APPROVED',
        })
        .catch((e: unknown) => e);
      expect((selfErr as GraphQLError).extensions.code).toBe('VAL-001');

      // Valid practice recorded and audited
      const practice = await service.recordPractice(managerActor, {
        publicId: '019b2f6e-8c3a-7d41-9a2b-3c4d5e6f7a03',
        traineeUserId: VENDOR_USER_ID,
        procedureDocumentId: 1n,
        result: 'APPROVED',
        notes: 'Completó la guía sin observaciones',
      });
      expect(practice).toMatchObject({
        traineeUserId: VENDOR_USER_ID,
        supervisorUserId: MANAGER_USER_ID,
        result: 'APPROVED',
      });

      // Worker without procedures.practice.read sees only own practices even if passing another traineeUserId
      const own = await service.listPractices(
        VENDOR_USER_ID,
        false,
        MANAGER_USER_ID,
      );
      expect(own).toHaveLength(1);
      expect(own[0].traineeUserId).toBe(VENDOR_USER_ID);

      // Manager sees all
      const all = await service.listPractices(MANAGER_USER_ID, true);
      expect(all).toHaveLength(1);
    });
  });
});
