import type { I18nContext } from '@nestjs/i18n';
import type { GraphQLError } from 'graphql';
import type { StockService } from '../stock/stock.service.js';
import { AssistantUnavailableError } from './assistant.gateway.js';
import { AssistantService } from './assistant.service.js';
import { FakeAssistantGateway } from './testing/fake-assistant.gateway.js';
import { FakeAssistantRepository } from './testing/fake-assistant.repository.js';

function setup() {
  const gateway = new FakeAssistantGateway();
  const repo = new FakeAssistantRepository();
  const stock = {
    summaries: vi.fn((ids: bigint[]) =>
      Promise.resolve(
        new Map(
          ids.map((id) => [
            id,
            {
              id: `p-${id}`,
              oemCode: `OEM-${id}`,
              name: `Pieza ${id}`,
              manufacturerBrand: 'Denso',
              availability: 'AVAILABLE',
              price: {},
            },
          ]),
        ),
      ),
    ),
  } as unknown as StockService;
  const service = new AssistantService(gateway, repo, stock, {
    locale: 'es',
  } as I18nContext);
  return { gateway, repo, service };
}

const answer = (...candidates: Array<[string, number, string[]]>) => ({
  status: 'ANSWER' as const,
  interpretation: { category: 'frenos' },
  candidates: candidates.map(([productPublicId, confidence, chunks]) => ({
    productPublicId,
    confidence,
    chunks: chunks.map((k) => ({ knowledgeChunkPublicId: k })),
  })),
});

describe('AssistantService.ask', () => {
  it('answers with checked candidates, their sources and confidence, stored with trace and time', async () => {
    const { service, gateway, repo } = setup();
    gateway.next = answer(['p-1', 0.82, ['k-1']]);
    const result = await service.ask(
      { text: ' pastillas Corolla 2008 ', carId: 9n },
      4n,
      'trace-1',
    );
    expect(result).toMatchObject({
      status: 'ANSWER',
      lowConfidence: false,
      fallback: false,
      message: null,
      queryId: 'q-1',
    });
    expect(result.candidates).toEqual([
      {
        product: expect.objectContaining({ id: 'p-1' }),
        confidence: 0.82,
        suggestion: true,
        sources: [
          {
            title: 'Catálogo Denso',
            version: '2026',
            page: 12,
            section: 'Frenos',
          },
        ],
      },
    ]);
    expect(gateway.requests[0]).toMatchObject({
      text: 'pastillas Corolla 2008',
      vehicle: { carId: '9' },
      locale: 'es',
    });
    expect(repo.rows[0]).toMatchObject({
      userId: 4n,
      channel: 'WEB',
      status: 'ANSWER',
      traceId: 'trace-1',
      inputText: 'pastillas Corolla 2008',
    });
    expect(repo.rows[0].responseMs).toBeGreaterThanOrEqual(0);
    expect(repo.rows[0].candidates).toEqual([
      {
        productId: '1',
        productPublicId: 'p-1',
        confidence: 0.82,
        chunks: [
          {
            knowledgeChunkPublicId: 'k-1',
            title: 'Catálogo Denso',
            version: '2026',
            page: 12,
            section: 'Frenos',
          },
        ],
      },
    ]);
  });

  it('an inactive part, or one citing only a retired source, is never returned', async () => {
    const { service, gateway } = setup();
    gateway.next = answer(
      ['p-off', 0.95, ['k-1']],
      ['p-2', 0.9, ['k-retired']],
      ['p-1', 0.6, ['k-1', 'k-retired']],
    );
    const result = await service.ask({ text: 'filtro' }, null, 't');
    expect(result.candidates.map((x) => x.product.id)).toEqual(['p-1']);
    expect(result.candidates[0].sources).toHaveLength(1);
    expect(result).toMatchObject({ status: 'ANSWER', lowConfidence: true });
    expect(result.message).toBeTruthy();
  });

  it('nothing left after the check, or confidence below 0.50, abstains with the message', async () => {
    const { service, gateway, repo } = setup();
    gateway.next = answer(['p-off', 0.95, ['k-1']]);
    expect(await service.ask({ text: 'x' }, null, 't')).toMatchObject({
      status: 'ABSTAIN',
      candidates: [],
    });
    gateway.next = answer(['p-1', 0.49, ['k-1']]);
    const low = await service.ask({ text: 'x' }, null, 't');
    expect(low).toMatchObject({
      status: 'ABSTAIN',
      candidates: [],
      fallback: false,
    });
    expect(low.message).toBeTruthy();
    expect(repo.rows.map((r) => r.status)).toEqual(['ABSTAIN', 'ABSTAIN']);
  });

  it('CLARIFY asks and lists no parts', async () => {
    const { service, gateway } = setup();
    gateway.next = {
      ...answer(['p-1', 0.9, ['k-1']]),
      status: 'CLARIFY',
      clarification: '¿Qué año es el vehículo?',
    };
    expect(
      await service.ask({ text: 'pastillas corolla' }, null, 't'),
    ).toMatchObject({
      status: 'CLARIFY',
      clarification: '¿Qué año es el vehículo?',
      candidates: [],
    });
  });

  it('a failing assistant falls back to the conventional search and the attempt is stored', async () => {
    const { service, gateway, repo } = setup();
    gateway.next = new AssistantUnavailableError();
    const result = await service.ask({ text: 'bujías' }, null, 't');
    expect(result).toMatchObject({
      status: 'ABSTAIN',
      fallback: true,
      fallbackOperations: ['searchByCode', 'searchByVehicle'],
      interpretation: { reason: 'UNAVAILABLE' },
    });
    expect(repo.rows[0]).toMatchObject({
      status: 'ABSTAIN',
      interpretation: { reason: 'UNAVAILABLE' },
      userId: null,
    });
  });

  it('no answer in 10 s: fallback, the request is aborted and the time is stored', async () => {
    vi.useFakeTimers();
    try {
      const { service, gateway, repo } = setup();
      gateway.next = 'hang';
      const pending = service.ask({ text: 'bujías' }, null, 't');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await pending).toMatchObject({
        fallback: true,
        interpretation: { reason: 'TIMEOUT' },
      });
      expect(gateway.requests[0].signal.aborted).toBe(true);
      expect(repo.rows[0].responseMs).toBeGreaterThanOrEqual(10_000);
    } finally {
      vi.useRealTimers();
    }
  });

  it('empty text is VAL-001 and nothing is asked', async () => {
    const { service, gateway } = setup();
    const error = (await service
      .ask({ text: '  ' }, null, 't')
      .catch((e: unknown) => e)) as GraphQLError;
    expect(error.extensions).toMatchObject({
      code: 'VAL-001',
      details: { field: 'text', reason: 'REQUIRED' },
    });
    expect(gateway.requests).toHaveLength(0);
  });
});

describe('AssistantService.confirm', () => {
  async function asked(userId: bigint | null) {
    const ctx = setup();
    ctx.gateway.next = answer(['p-1', 0.9, ['k-1']], ['p-2', 0.8, ['k-1']]);
    const { queryId } = await ctx.service.ask({ text: 'x' }, userId, 't');
    return { ...ctx, queryId };
  }
  const codeOf = async (p: Promise<unknown>) =>
    ((await p.catch((e: unknown) => e)) as GraphQLError).extensions.code;

  it('stores the chosen candidate; confirming it again does not fail', async () => {
    const { service, repo, queryId } = await asked(null);
    expect(await service.confirm(queryId, 'p-2', null)).toEqual({
      queryId,
      productId: 'p-2',
      confirmed: true,
    });
    await expect(service.confirm(queryId, 'p-2', null)).resolves.toMatchObject({
      confirmed: true,
    });
    expect(repo.rows[0].chosenProductId).toBe(2n);
  });

  it('a part that was not suggested is INVALID; another part after a choice is CONFLICT', async () => {
    const { service, queryId } = await asked(null);
    expect(await codeOf(service.confirm(queryId, 'p-off', null))).toBe(
      'VAL-001',
    );
    await service.confirm(queryId, 'p-1', null);
    expect(await codeOf(service.confirm(queryId, 'p-2', null))).toBe(
      'CONFLICT',
    );
  });

  it("only the owner confirms a customer's query; unknown query is NOT_FOUND", async () => {
    const { service, queryId } = await asked(4n);
    expect(await codeOf(service.confirm(queryId, 'p-1', 5n))).toBe('NOT_FOUND');
    expect(await codeOf(service.confirm(queryId, 'p-1', null))).toBe(
      'NOT_FOUND',
    );
    expect(await codeOf(service.confirm('nope', 'p-1', 4n))).toBe('NOT_FOUND');
    await expect(service.confirm(queryId, 'p-1', 4n)).resolves.toMatchObject({
      confirmed: true,
    });
  });
});
