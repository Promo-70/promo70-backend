import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { validationError } from '../common/validation-error.js';
import '../i18n/translations.js';

export const PROCEDURE_DOC_TYPES = [
  'OPERATIONAL_PROCEDURE',
  'TECHNICAL_CASE',
  'TRAINING_MATERIAL',
] as const;

export type ProcedureDocType = (typeof PROCEDURE_DOC_TYPES)[number];

export const PRACTICE_RESULTS = ['APPROVED', 'NEEDS_REINFORCEMENT'] as const;
export type PracticeResult = (typeof PRACTICE_RESULTS)[number];

const DOC_TYPE_SET = new Set<string>(PROCEDURE_DOC_TYPES);
const PRACTICE_RESULT_SET = new Set<string>(PRACTICE_RESULTS);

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
  if (
    !Number.isInteger(resolvedTake) ||
    resolvedTake <= 0 ||
    resolvedTake > MAX_PROCEDURE_TAKE
  ) {
    throw validationError('take', 'INVALID');
  }
  return { skip: resolvedSkip, take: resolvedTake };
}

/** Validates the question text sent to `askProcedureAssistant` (TH-01 RT-05). */
export function validateAskProcedureText(
  text: string | null | undefined,
): string {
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

/** True when every cited chunk (at least one) maps to an authorized, active chunk. */
export function allCitationsAuthorized(
  cited: readonly CitedChunkInput[],
  authorizedByChunkId: ReadonlyMap<string, AuthorizedChunkRecord>,
): boolean {
  return (
    cited.length > 0 &&
    cited.every((item) => authorizedByChunkId.has(item.knowledgeChunkPublicId))
  );
}

/**
 * True when the gateway echoed the document scope it applied and that scope is inside the
 * allowlist sent to it. A missing echo means the allowlist cannot be shown to have been honoured.
 */
export function scopeHonoured(
  applied: readonly string[] | null | undefined,
  allowed: readonly string[],
): boolean {
  if (!applied) return false;
  const allowedSet = new Set(allowed);
  return applied.every((id) => allowedSet.has(id));
}

export interface PublishProcedureInput {
  code?: string | null;
  title?: string | null;
  docType?: string | null;
  contentMarkdown?: string | null;
  version?: string | null;
  roleCodes?: readonly string[] | null;
  replacesDocumentId?: bigint | null;
}

export interface ValidatedPublishProcedureInput {
  code: string;
  title: string;
  docType: ProcedureDocType;
  contentMarkdown: string;
  version: string;
  /** `undefined` means inherit from replaced document (or empty for brand-new doc). */
  roleCodes?: string[];
  replacesDocumentId?: bigint;
}

/** Validates `publishProcedureDocument(input)` fields (TH-02 RF-01..RF-03). */
export function validatePublishProcedureInput(
  input: PublishProcedureInput,
): ValidatedPublishProcedureInput {
  const code = (input.code ?? '').trim();
  if (!code) throw validationError('code', 'REQUIRED');
  if (code.length > 50) throw validationError('code', 'INVALID');

  const title = (input.title ?? '').trim();
  if (!title) throw validationError('title', 'REQUIRED');
  if (title.length > 200) throw validationError('title', 'INVALID');

  const rawType = (input.docType ?? '').trim().toUpperCase();
  if (!rawType) throw validationError('docType', 'REQUIRED');
  if (!DOC_TYPE_SET.has(rawType)) throw validationError('docType', 'INVALID');

  const contentMarkdown = (input.contentMarkdown ?? '').trim();
  if (!contentMarkdown) throw validationError('contentMarkdown', 'REQUIRED');

  const version = (input.version ?? '').trim();
  if (!version) throw validationError('version', 'REQUIRED');
  if (version.length > 30) throw validationError('version', 'INVALID');

  let roleCodes: string[] | undefined;
  if (input.roleCodes !== undefined && input.roleCodes !== null) {
    const cleaned = [
      ...new Set(
        input.roleCodes.map((c) => c.trim().toUpperCase()).filter(Boolean),
      ),
    ];
    if (cleaned.length !== input.roleCodes.length) {
      // Check for blank entries while allowing deduplication of valid codes
      if (input.roleCodes.some((c) => !c || !c.trim())) {
        throw validationError('roleCodes', 'INVALID');
      }
    }
    roleCodes = cleaned;
  }

  return {
    code,
    title,
    docType: rawType as ProcedureDocType,
    contentMarkdown,
    version,
    ...(roleCodes !== undefined ? { roleCodes } : {}),
    ...(input.replacesDocumentId != null
      ? { replacesDocumentId: input.replacesDocumentId }
      : {}),
  };
}

export interface RecordPracticeInput {
  publicId?: string | null;
  traineeUserId?: bigint | null;
  procedureDocumentId?: bigint | null;
  result?: string | null;
  notes?: string | null;
}

export interface ValidatedRecordPracticeInput {
  publicId: string;
  traineeUserId: bigint;
  procedureDocumentId: bigint;
  result: PracticeResult;
  notes: string | null;
}

/** Validates `recordSupervisedPractice(input)` fields (TH-02 RF-04 & RT-02). */
export function validateRecordPracticeInput(
  input: RecordPracticeInput,
  supervisorUserId: bigint,
): ValidatedRecordPracticeInput {
  const publicId = (input.publicId ?? '').trim();
  if (!publicId) throw validationError('publicId', 'REQUIRED');
  if (input.traineeUserId == null)
    throw validationError('traineeUserId', 'REQUIRED');
  if (input.traineeUserId === supervisorUserId) {
    throw new GraphQLError(t('errors.procedures.selfPractice'), {
      extensions: {
        code: 'VAL-001',
        details: { field: 'traineeUserId', reason: 'INVALID' },
      },
    });
  }
  if (input.procedureDocumentId == null)
    throw validationError('procedureDocumentId', 'REQUIRED');

  const rawResult = (input.result ?? '').trim().toUpperCase();
  if (!rawResult) throw validationError('result', 'REQUIRED');
  if (!PRACTICE_RESULT_SET.has(rawResult))
    throw validationError('result', 'INVALID');

  const notes = input.notes?.trim() || null;
  if (notes && notes.length > 2000) throw validationError('notes', 'INVALID');

  return {
    publicId,
    traineeUserId: input.traineeUserId,
    procedureDocumentId: input.procedureDocumentId,
    result: rawResult as PracticeResult,
    notes,
  };
}
