import { validationError } from '../common/validation-error.js';

export const PROCEDURE_DOC_TYPES = [
  'OPERATIONAL_PROCEDURE',
  'TECHNICAL_CASE',
  'TRAINING_MATERIAL',
] as const;

export type ProcedureDocType = (typeof PROCEDURE_DOC_TYPES)[number];

const DOC_TYPE_SET = new Set<string>(PROCEDURE_DOC_TYPES);

export const DEFAULT_PROCEDURE_TAKE = 50;
export const MAX_PROCEDURE_TAKE = 500;
export const MAX_ASK_TEXT_LENGTH = 2000;

export interface ProcedureFilterInput {
  docType?: string | null;
  search?: string | null;
  code?: string | null;
}

export interface ValidatedProcedureFilter {
  docType?: ProcedureDocType;
  search?: string;
  code?: string;
}

/** Validates procedure listing/search filters (TH-01 RF-01). */
export function validateProcedureFilter(
  filter?: ProcedureFilterInput | null,
): ValidatedProcedureFilter {
  if (!filter) return {};

  let docType: ProcedureDocType | undefined;
  if (filter.docType != null && filter.docType.trim() !== '') {
    const normalized = filter.docType.trim().toUpperCase();
    if (!DOC_TYPE_SET.has(normalized)) {
      throw validationError('docType', 'INVALID');
    }
    docType = normalized as ProcedureDocType;
  }

  const search = filter.search?.trim() || undefined;
  if (search && search.length > 200) {
    throw validationError('search', 'INVALID');
  }

  const code = filter.code?.trim() || undefined;
  if (code && code.length > 50) {
    throw validationError('code', 'INVALID');
  }

  return {
    ...(docType !== undefined ? { docType } : {}),
    ...(search !== undefined ? { search } : {}),
    ...(code !== undefined ? { code } : {}),
  };
}

/** Validates pagination arguments (`skip`/`take`) for procedure queries. */
export function procedurePage(
  skip?: number | null,
  take?: number | null,
): { skip: number; take: number } {
  const resolvedSkip = skip ?? 0;
  const resolvedTake = take ?? DEFAULT_PROCEDURE_TAKE;
  if (!Number.isInteger(resolvedSkip) || resolvedSkip < 0) {
    throw validationError('skip', 'INVALID');
  }
  if (!Number.isInteger(resolvedTake) || resolvedTake <= 0 || resolvedTake > MAX_PROCEDURE_TAKE) {
    throw validationError('take', 'INVALID');
  }
  return { skip: resolvedSkip, take: resolvedTake };
}

/** Validates the question text sent to `askProcedureAssistant` (TH-01 RT-05). */
export function validateAskProcedureText(text: string | null | undefined): string {
  const trimmed = (text ?? '').trim();
  if (!trimmed) {
    throw validationError('text', 'REQUIRED');
  }
  if (trimmed.length > MAX_ASK_TEXT_LENGTH) {
    throw validationError('text', 'INVALID');
  }
  return trimmed;
}

/**
 * Pure row-level access rule (TH-01 RF-01 & RF-04):
 * - Only current (`isCurrent = true`) documents are visible.
 * - Documents without any `ProcedureRoleAccess` rows are visible ONLY to users with
 *   `procedures.document.manage`.
 * - Otherwise, visible to `procedures.document.manage` OR any user holding at least one
 *   of the document's authorized role IDs.
 */
export function canAccessProcedureDocument(
  doc: { isCurrent: boolean; roleIds: readonly bigint[] },
  userRoleIds: ReadonlySet<bigint>,
  canManage: boolean,
): boolean {
  if (!doc.isCurrent) return false;
  if (canManage) return true;
  if (doc.roleIds.length === 0) return false;
  return doc.roleIds.some((roleId) => userRoleIds.has(roleId));
}

export interface CitedChunkInput {
  knowledgeChunkPublicId: string;
  page?: number | null;
  section?: string | null;
}

export interface AuthorizedChunkRecord {
  knowledgeChunkPublicId: string;
  documentId: bigint;
  documentPublicId: string;
  code: string;
  title: string;
  version: string;
  page: number | null;
  section: string | null;
}

export interface ValidatedProcedureCitation {
  knowledgeChunkPublicId: string;
  documentId: bigint;
  documentPublicId: string;
  code: string;
  title: string;
  version: string;
  page: number | null;
  section: string | null;
}

/**
 * Defense-in-depth citation revalidation (TH-01 RT-03):
 * Discards any citation whose chunk does not belong to an active chunk of an authorized document
 * and deduplicates by `knowledgeChunkPublicId`.
 */
export function filterAuthorizedCitations(
  cited: readonly CitedChunkInput[],
  authorizedByChunkId: ReadonlyMap<string, AuthorizedChunkRecord>,
): ValidatedProcedureCitation[] {
  const seen = new Set<string>();
  const result: ValidatedProcedureCitation[] = [];

  for (const item of cited) {
    if (seen.has(item.knowledgeChunkPublicId)) continue;
    const match = authorizedByChunkId.get(item.knowledgeChunkPublicId);
    if (!match) continue;
    seen.add(item.knowledgeChunkPublicId);
    result.push({
      knowledgeChunkPublicId: match.knowledgeChunkPublicId,
      documentId: match.documentId,
      documentPublicId: match.documentPublicId,
      code: match.code,
      title: match.title,
      version: match.version,
      page: item.page ?? match.page ?? null,
      section: item.section ?? match.section ?? null,
    });
  }

  return result;
}
