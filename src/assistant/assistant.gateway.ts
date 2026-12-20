import { Injectable } from '@nestjs/common';

export const ASSISTANT_GATEWAY = Symbol('ASSISTANT_GATEWAY');

export interface AssistantGatewayRequest {
  text: string;
  vehicle?: { carId?: string; text?: string };
  locale: string;
  /** Aborted when the backend stops waiting (10 s) */
  signal: AbortSignal;
}

export interface AssistantGatewayCandidate {
  productPublicId: string;
  /** 0 to 1 */
  confidence: number;
  chunks: Array<{
    knowledgeChunkPublicId: string;
    page?: number | null;
    section?: string | null;
  }>;
}

export interface AssistantGatewayResponse {
  status: 'ANSWER' | 'CLARIFY' | 'ABSTAIN';
  interpretation: unknown;
  clarification?: string | null;
  candidates: AssistantGatewayCandidate[];
}

/**
 * The AI team's assistant (inference, EmbeddingGemma embeddings, HNSW index) behind one call (SE-02).
 * Shape to confirm with the AI lead: response fields, confidence scale, and whether retired sources
 * are filtered in the vector query (the backend checks them again anyway).
 */
export interface AssistantGateway {
  query(request: AssistantGatewayRequest): Promise<AssistantGatewayResponse>;
}

export class AssistantUnavailableError extends Error {
  constructor() {
    super('Assistant not available');
  }
}

/** Default until the AI team delivers the implementation: always unavailable, so clients fall back. */
@Injectable()
export class NullAssistantGateway implements AssistantGateway {
  query(): Promise<AssistantGatewayResponse> {
    return Promise.reject(new AssistantUnavailableError());
  }
}
