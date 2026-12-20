import { validationError } from '../common/validation-error.js';

/** Below this confidence the assistant abstains (RF-03). */
export const MIN_CONFIDENCE = 0.5;
/** Up to this confidence (inclusive) the candidates come with a warning. */
export const LOW_CONFIDENCE_UP_TO = 0.7;
export const MAX_CANDIDATES = 5;
export const ASSISTANT_TIMEOUT_MS = 10_000;
export const MAX_TEXT = 1000;

export function assistantText(raw: string | null | undefined): string {
  const text = raw?.trim();
  if (!text) throw validationError('text', 'REQUIRED');
  if (text.length > MAX_TEXT) throw validationError('text', 'INVALID');
  return text;
}

export interface Ranked {
  confidence: number;
}

export type Decision<T> =
  | { status: 'CLARIFY'; lowConfidence: false; candidates: [] }
  | { status: 'ABSTAIN'; lowConfidence: false; candidates: [] }
  | { status: 'ANSWER'; lowConfidence: boolean; candidates: T[] };

/**
 * Final status from the gateway's status and the candidates that passed the catalog check: CLARIFY lists
 * no parts; no candidates or a best confidence below 0.50 abstains; 0.50 to 0.70 answers with a warning;
 * above 0.70 answers. At most 5 candidates, by confidence.
 */
export function decide<T extends Ranked>(
  status: 'ANSWER' | 'CLARIFY' | 'ABSTAIN',
  candidates: T[],
): Decision<T> {
  if (status === 'CLARIFY')
    return { status: 'CLARIFY', lowConfidence: false, candidates: [] };
  const valid = candidates.filter(
    (c) =>
      Number.isFinite(c.confidence) && c.confidence >= 0 && c.confidence <= 1,
  );
  if (status === 'ABSTAIN' || valid.length === 0)
    return { status: 'ABSTAIN', lowConfidence: false, candidates: [] };
  const ranked = [...valid]
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, MAX_CANDIDATES);
  const best = ranked[0].confidence;
  if (best < MIN_CONFIDENCE)
    return { status: 'ABSTAIN', lowConfidence: false, candidates: [] };
  return {
    status: 'ANSWER',
    lowConfidence: best <= LOW_CONFIDENCE_UP_TO,
    candidates: ranked,
  };
}
