import type { AuditActor, AuditEntry } from '../common/audit.js';
import type { Tx } from '../common/transaction.js';
import type {
  AssistantQueryStatus,
  SalesChannel,
} from '../generated/prisma/enums.js';
import type {
  AuthorizedChunkRecord,
  PracticeResult,
  ProcedureDocType,
  ValidatedProcedureFilter,
} from './procedure.rules.js';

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

export interface ProcedureVersionRow extends ProcedureDocumentSummaryRow {
  isCurrent: boolean;
  replacesDocumentId: bigint | null;
  roleCodes: string[];
}

export interface ReplacedProcedureTarget {
  id: bigint;
  publicId: string;
  code: string;
  version: string;
  isCurrent: boolean;
  roleIds: bigint[];
}

export interface SupervisedPracticeRow {
  id: bigint;
  publicId: string;
  traineeUserId: bigint;
  traineeName: string;
  supervisorUserId: bigint;
  supervisorName: string;
  procedureDocumentId: bigint;
  documentCode: string;
  documentTitle: string;
  documentVersion: string;
  result: string;
  notes: string | null;
  practicedAt: Date;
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

export interface CreatePublishedProcedureData {
  code: string;
  title: string;
  docType: ProcedureDocType;
  contentMarkdown: string;
  version: string;
  publishedBy: bigint;
  replacesDocumentId: bigint | null;
  roleIds: bigint[];
}

export interface CreateSupervisedPracticeData {
  publicId: string;
  traineeUserId: bigint;
  supervisorUserId: bigint;
  procedureDocumentId: bigint;
  result: PracticeResult;
  notes: string | null;
}

/**
 * Repository for procedures, versions, and append-only supervised practices (TH-01 / TH-02).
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

  recordAssistantQuery(
    data: NewProcedureAssistantQuery,
  ): Promise<{ publicId: string }>;

  // TH-02 publication & history
  runInTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  recordAudit(actor: AuditActor, entry: AuditEntry, tx: Tx): Promise<void>;
  /** Takes a per-code advisory lock for the transaction, then locks and returns the current version. */
  lockCurrentByCode(
    code: string,
    tx: Tx,
  ): Promise<ReplacedProcedureTarget | null>;
  findByIdForReplace(
    id: bigint,
    tx: Tx,
  ): Promise<ReplacedProcedureTarget | null>;
  versionExists(code: string, version: string, tx: Tx): Promise<boolean>;
  resolveActiveRoleIds(
    roleCodes: readonly string[],
    tx: Tx,
  ): Promise<{ ids: bigint[]; missing: string[] }>;
  retireDocument(documentId: bigint, tx: Tx): Promise<void>;
  createPublishedDocument(
    data: CreatePublishedProcedureData,
    tx: Tx,
  ): Promise<ProcedureVersionRow>;
  listHistoryByCode(code: string): Promise<ProcedureVersionRow[]>;

  // TH-02 supervised practices (append-only)
  findActiveUser(
    userId: bigint,
    tx: Tx,
  ): Promise<{ id: bigint; fullName: string } | null>;
  findDocumentExists(
    documentId: bigint,
    tx: Tx,
  ): Promise<{
    id: bigint;
    publicId: string;
    code: string;
    version: string;
    isCurrent: boolean;
  } | null>;
  findPracticeByPublicId(
    publicId: string,
    tx: Tx,
  ): Promise<SupervisedPracticeRow | null>;
  createSupervisedPractice(
    data: CreateSupervisedPracticeData,
    tx: Tx,
  ): Promise<SupervisedPracticeRow>;
  listSupervisedPractices(
    traineeUserId: bigint | undefined,
    page: { skip: number; take: number },
  ): Promise<SupervisedPracticeRow[]>;
}

export const PROCEDURE_REPOSITORY = Symbol('PROCEDURE_REPOSITORY');
