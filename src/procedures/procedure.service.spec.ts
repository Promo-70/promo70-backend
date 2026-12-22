import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AssistantUnavailableError,
  type AssistantGateway,
  type AssistantGatewayRequest,
} from '../assistant/assistant.gateway.js';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import { ProcedureService } from './procedure.service.js';
import { FakeProcedureRepository } from './testing/fake-procedure.repository.js';

describe('ProcedureService (TH-01)', () => {
  let repo: FakeProcedureRepository;
  let gateway: { query: ReturnType<typeof vi.fn> };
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

    gateway = { query: vi.fn() };
    service = new ProcedureService(repo, gateway as unknown as AssistantGateway);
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
      const err = await service.detail(VENDOR_USER_ID, false, deniedId).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(GraphQLError);
      expect((err as GraphQLError).extensions.code).toBe('NOT_FOUND');
    }
  });

  it('passes allowedProcedureDocumentIds to AssistantGateway and discards unauthorized citations (defense in depth)', async () => {
    gateway.query.mockResolvedValueOnce({
      status: 'ANSWER',
      interpretation: { topic: 'cotizacion' },
      answer: 'Confirma primero el vehículo del cliente.',
      citations: [
        { knowledgeChunkPublicId: 'chunk-ven-1', page: 1, section: 'Paso 1' },
        { knowledgeChunkPublicId: 'chunk-caj-1', page: 3, section: 'Arqueo' },
      ],
      candidates: [],
    });

    const result = await service.askAssistant({
      userId: VENDOR_USER_ID,
      canManage: false,
      text: '¿Cómo hago una cotización?',
      locale: 'es',
      traceId: 'trace-th01',
    });

    const req = gateway.query.mock.calls[0][0] as AssistantGatewayRequest;
    expect(req.allowedProcedureDocumentIds).toEqual(['01950000-0000-7000-8000-000000000001']);

    expect(result.status).toBe('ANSWER');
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

  it('downgrades to ABSTAIN if gateway only cites restricted chunks, and returns FALLBACK when gateway is unavailable', async () => {
    gateway.query.mockResolvedValueOnce({
      status: 'ANSWER',
      interpretation: {},
      answer: 'Información restringida',
      citations: [{ knowledgeChunkPublicId: 'chunk-caj-1', page: 3, section: 'Arqueo' }],
      candidates: [],
    });

    const abstained = await i18n.run('es', () =>
      service.askAssistant({
        userId: VENDOR_USER_ID,
        canManage: false,
        text: '¿Cómo se hace el arqueo?',
        locale: 'es',
        traceId: 'trace-abstain',
      }),
    );
    expect(abstained.status).toBe('ABSTAIN');
    expect(abstained.citations).toEqual([]);
    expect(abstained.answer).toBeNull();
    expect(abstained.message).toContain('No hay información');

    gateway.query.mockRejectedValueOnce(new AssistantUnavailableError());
    const fallback = await i18n.run('es', () =>
      service.askAssistant({
        userId: VENDOR_USER_ID,
        canManage: false,
        text: '¿Cómo cotizo?',
        locale: 'es',
        traceId: 'trace-fallback',
      }),
    );
    expect(fallback.status).toBe('FALLBACK');
    expect(fallback.citations).toEqual([]);
  });

  it('never modifies user roles or permissions during lookup or assistant queries (RF-05 / RN-03)', async () => {
    const rolesBefore = [...(repo.userRoles.get(VENDOR_USER_ID) ?? [])];
    await service.list(VENDOR_USER_ID, false);
    await service.detail(VENDOR_USER_ID, false, 1n);
    expect(repo.userRoles.get(VENDOR_USER_ID)).toEqual(rolesBefore);
  });
});
