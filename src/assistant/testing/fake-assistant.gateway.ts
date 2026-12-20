import type {
  AssistantGateway,
  AssistantGatewayRequest,
  AssistantGatewayResponse,
} from '../assistant.gateway.js';

/** Gateway for tests: answers what `next` holds, fails, or never answers (to test the 10 s limit). */
export class FakeAssistantGateway implements AssistantGateway {
  next: AssistantGatewayResponse | Error | 'hang' = {
    status: 'ABSTAIN',
    interpretation: {},
    candidates: [],
  };
  requests: AssistantGatewayRequest[] = [];

  query(request: AssistantGatewayRequest): Promise<AssistantGatewayResponse> {
    this.requests.push(request);
    const next = this.next;
    if (next === 'hang') return new Promise(() => undefined);
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve(structuredClone(next));
  }
}
