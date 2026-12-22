import type { AssistantQueryStatus, SalesChannel } from '../generated/prisma/enums.js';
import type { AuthorizedChunkRecord, ValidatedProcedureFilter } from './procedure.rules.js';

export interface ProcedureDocumentSummaryRow {
  id: bigint;
  publicId: string;
  code: string;
  title: string;
  docType: string;
  version: string;
  publishedByName: string;
  publishedAt: Date;
}

export interface ProcedureDocumentDetailRow extends ProcedureDocumentSummaryRow {
  contentMarkdown: string;
}

export interface AccessibleProcedureRef {
  id: bigint;
  publicId: string;
  code: string;
  title: string;
  version: string;
}

export interface NewProcedureAssistantQuery {
  userId: bigint;
  channel: SalesChannel;
  inputText: string;
  interpretation?: unknown;
  status: AssistantQueryStatus;
  candidates?: unknown;
  traceId: string;
  responseMs: number;
}

/**
 * Read-only access repository for procedures and cases (TH-01).
 * Intentionally has NO write methods for `UserRole` or `RolePermission` (RF-05 / RN-03).
 */
export interface ProcedureRepository {
  listAccessible(
    userId: bigint,
    canManage: boolean,
    filter: ValidatedProcedureFilter,
    page: { skip: number; take: number },
  ): Promise<ProcedureDocumentSummaryRow[]>;

  findAccessibleById(
    userId: bigint,
    canManage: boolean,
    id: bigint,
  ): Promise<ProcedureDocumentDetailRow | null>;

  findAccessibleDocumentRefs(
    userId: bigint,
    canManage: boolean,
  ): Promise<AccessibleProcedureRef[]>;

  findActiveChunksByPublicIds(
    chunkPublicIds: readonly string[],
    allowedDocumentIds: readonly bigint[],
  ): Promise<AuthorizedChunkRecord[]>;

  recordAssistantQuery(data: NewProcedureAssistantQuery): Promise<{ publicId: string }>;
}

export const PROCEDURE_REPOSITORY = Symbol('PROCEDURE_REPOSITORY');
