import { validationError } from '../common/validation-error.js';

/** Kinds of technical source the assistant may cite (SE-04 RF-01). */
export const SOURCE_TYPES = [
  'SUPPLIER_CATALOG',
  'OEM_MANUAL',
  'INTERNAL_VERIFIED_CASE',
] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const MAX_TITLE = 250;
export const MAX_VERSION = 50;

/** Control queries per run, and how many must pass before publishing (RN-25). */
export const CONTROL_QUERY_COUNT = 20;
export const CONTROL_QUERIES_TO_PASS = 18;
/** A control query passes when the right reference is among the first three results. */
export const PASSING_RANK = 3;

export interface SourceDataInput {
  title?: string | null;
  sourceType?: string | null;
  version?: string | null;
}

export interface SourceData {
  title: string;
  sourceType: SourceType;
  version: string;
}

/** Trims and checks title (250), version (50) and type (one of SOURCE_TYPES). VAL-001 on the first bad field. */
export function sourceData(input: SourceDataInput): SourceData {
  const title = required('title', input.title, MAX_TITLE);
  const version = required('version', input.version, MAX_VERSION);
  const sourceType = input.sourceType?.trim();
  if (!sourceType) throw validationError('sourceType', 'REQUIRED');
  if (!(SOURCE_TYPES as readonly string[]).includes(sourceType))
    throw validationError('sourceType', 'INVALID');
  return { title, sourceType: sourceType as SourceType, version };
}

function required(
  field: string,
  value: string | null | undefined,
  max: number,
): string {
  const text = value?.trim();
  if (!text) throw validationError(field, 'REQUIRED');
  if (text.length > max) throw validationError(field, 'INVALID');
  return text;
}

/** What a control query expects to find: a page or code, or a product. */
export interface ControlExpectation {
  expectedReference: string | null;
  expectedProductId: bigint | null;
}

/** One search result from the indexing gateway, best first. */
export interface SearchHit {
  reference: string | null;
  productId: bigint | null;
}

/**
 * 1-based position of the first result that matches the expectation, or null when none does.
 * References compare without case or surrounding spaces.
 */
export function hitRank(
  expectation: ControlExpectation,
  results: readonly SearchHit[],
): number | null {
  const reference = normalize(expectation.expectedReference);
  const productId = expectation.expectedProductId;
  if (!reference && productId == null) return null;
  const index = results.findIndex(
    (r) =>
      (reference !== null && normalize(r.reference) === reference) ||
      (productId != null && r.productId != null && r.productId === productId),
  );
  return index < 0 ? null : index + 1;
}

function normalize(value: string | null | undefined): string | null {
  const text = value?.trim().toLowerCase();
  return text ? text : null;
}

/** true when the first hit is within the first three results. */
export function passes(rank: number | null): boolean {
  return rank !== null && rank >= 1 && rank <= PASSING_RANK;
}

/** Number of runs whose hit_rank is between 1 and 3. */
export function passRate(runs: readonly { hitRank: number | null }[]): number {
  return runs.filter((r) => passes(r.hitRank)).length;
}

/** A run may publish its source only with exactly 20 queries and at least 18 hits (RN-25). */
export function canPublish(
  runs: readonly { hitRank: number | null }[],
): boolean {
  return (
    runs.length === CONTROL_QUERY_COUNT &&
    passRate(runs) >= CONTROL_QUERIES_TO_PASS
  );
}

/** The PDF signature and end marker (RT-02): type is checked by content, not by extension. */
const PDF_HEADER = '%PDF-';
const PDF_TRAILER = '%%EOF';

/** true when the first bytes are a PDF header. */
export function isPdfHeader(head: Uint8Array): boolean {
  return (
    Buffer.from(head).subarray(0, PDF_HEADER.length).toString('latin1') ===
    PDF_HEADER
  );
}

/** true when the last bytes contain the end-of-file marker: a truncated upload has none. */
export function hasPdfTrailer(tail: Uint8Array): boolean {
  return Buffer.from(tail).toString('latin1').includes(PDF_TRAILER);
}
