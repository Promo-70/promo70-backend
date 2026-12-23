import { randomUUID } from 'node:crypto';
import type { AuditActor, AuditEntry } from '../../common/audit.js';
import type { Tx } from '../../common/transaction.js';
import {
  canAccessProcedureDocument,
  type AuthorizedChunkRecord,
  type ValidatedProcedureFilter,
} from '../procedure.rules.js';
import type {
  AccessibleProcedureRef,
  CreatePublishedProcedureData,
  CreateSupervisedPracticeData,
  NewProcedureAssistantQuery,
  ProcedureDocumentDetailRow,
  ProcedureDocumentSummaryRow,
  ProcedureRepository,
  ProcedureVersionRow,
  ReplacedProcedureTarget,
  SupervisedPracticeRow,
} from '../procedure.repository.js';

export interface FakeProcedureDoc extends ProcedureDocumentDetailRow {
  isCurrent: boolean;
  replacesDocumentId?: bigint | null;
  roleIds: bigint[];
}

export interface FakeKnowledgeChunk {
  publicId: string;
  procedureDocumentId: bigint;
  isActive: boolean;
  page: number | null;
  section: string | null;
}

/** In-memory ProcedureRepository for unit tests (TH-01 & TH-02). */
export class FakeProcedureRepository implements ProcedureRepository {
  userRoles = new Map<bigint, bigint[]>();
  activeUsers = new Map<bigint, { id: bigint; fullName: string }>([
    [10n, { id: 10n, fullName: 'Juan Vendedor' }],
    [20n, { id: 20n, fullName: 'Ana Gerente' }],
  ]);
  activeRoles = new Map<string, bigint>([
    ['VENDEDOR', 2n],
    ['CAJERO', 3n],
    ['ALMACENISTA', 4n],
    ['CATALOGO', 5n],
    ['GERENTE', 6n],
  ]);
  documents: FakeProcedureDoc[] = [];
  chunks: FakeKnowledgeChunk[] = [];
  practices: SupervisedPracticeRow[] = [];
  recordedQueries: Array<NewProcedureAssistantQuery & { publicId: string }> =
    [];
  audits: Array<{ actor: AuditActor; entry: AuditEntry }> = [];
  private nextDocId = 100n;
  private nextPracticeId = 1n;

  private roleSetOf(userId: bigint): Set<bigint> {
    return new Set(this.userRoles.get(userId) ?? []);
  }

  private roleCodeById(roleId: bigint): string {
    for (const [code, id] of this.activeRoles.entries()) {
      if (id === roleId) return code;
    }
    return String(roleId);
  }

  private accessibleDocs(
    userId: bigint,
    canManage: boolean,
  ): FakeProcedureDoc[] {
    const roles = this.roleSetOf(userId);
    return this.documents.filter((d) =>
      canAccessProcedureDocument(d, roles, canManage),
    );
  }

  async listAccessible(
    userId: bigint,
    canManage: boolean,
    filter: ValidatedProcedureFilter,
    page: { skip: number; take: number },
  ): Promise<ProcedureDocumentSummaryRow[]> {
    const search = filter.search?.toLowerCase();
    const code = filter.code?.toLowerCase();
    return this.accessibleDocs(userId, canManage)
      .filter((d) => !filter.docType || d.docType === filter.docType)
      .filter((d) => !code || d.code.toLowerCase().includes(code))
      .filter(
        (d) =>
          !search ||
          d.title.toLowerCase().includes(search) ||
          d.contentMarkdown.toLowerCase().includes(search),
      )
      .sort(
        (a, b) =>
          b.publishedAt.getTime() - a.publishedAt.getTime() ||
          Number(b.id - a.id),
      )
      .slice(page.skip, page.skip + page.take)
      .map(
        ({
          isCurrent: _c,
          roleIds: _r,
          contentMarkdown: _m,
          replacesDocumentId: _rep,
          ...summary
        }) => summary,
      );
  }

  async findAccessibleById(
    userId: bigint,
    canManage: boolean,
    id: bigint,
  ): Promise<ProcedureDocumentDetailRow | null> {
    const found = this.accessibleDocs(userId, canManage).find(
      (d) => d.id === id,
    );
    if (!found) return null;
    const {
      isCurrent: _c,
      roleIds: _r,
      replacesDocumentId: _rep,
      ...detail
    } = found;
    return detail;
  }

  async findAccessibleDocumentRefs(
    userId: bigint,
    canManage: boolean,
  ): Promise<AccessibleProcedureRef[]> {
    return this.accessibleDocs(userId, canManage).map(
      ({ id, publicId, code, title, version }) => ({
        id,
        publicId,
        code,
        title,
        version,
      }),
    );
  }

  async findActiveChunksByPublicIds(
    chunkPublicIds: readonly string[],
    allowedDocumentIds: readonly bigint[],
  ): Promise<AuthorizedChunkRecord[]> {
    const allowedSet = new Set(allowedDocumentIds);
    const idSet = new Set(chunkPublicIds);
    const result: AuthorizedChunkRecord[] = [];
    for (const chunk of this.chunks) {
      if (
        !chunk.isActive ||
        !idSet.has(chunk.publicId) ||
        !allowedSet.has(chunk.procedureDocumentId)
      ) {
        continue;
      }
      const doc = this.documents.find(
        (d) => d.id === chunk.procedureDocumentId && d.isCurrent,
      );
      if (!doc) continue;
      result.push({
        knowledgeChunkPublicId: chunk.publicId,
        documentId: doc.id,
        documentPublicId: doc.publicId,
        code: doc.code,
        title: doc.title,
        version: doc.version,
        page: chunk.page,
        section: chunk.section,
      });
    }
    return result;
  }

  async recordAssistantQuery(
    data: NewProcedureAssistantQuery,
  ): Promise<{ publicId: string }> {
    const publicId = randomUUID();
    this.recordedQueries.push({ ...data, publicId });
    return { publicId };
  }

  async runInTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return fn(undefined as unknown as Tx);
  }

  async recordAudit(actor: AuditActor, entry: AuditEntry): Promise<void> {
    this.audits.push({ actor, entry });
  }

  async lockCurrentByCode(
    code: string,
  ): Promise<ReplacedProcedureTarget | null> {
    const doc = this.documents.find((d) => d.code === code && d.isCurrent);
    if (!doc) return null;
    return {
      id: doc.id,
      publicId: doc.publicId,
      code: doc.code,
      version: doc.version,
      isCurrent: doc.isCurrent,
      roleIds: [...doc.roleIds],
    };
  }

  async findByIdForReplace(
    id: bigint,
  ): Promise<ReplacedProcedureTarget | null> {
    const doc = this.documents.find((d) => d.id === id);
    if (!doc) return null;
    return {
      id: doc.id,
      publicId: doc.publicId,
      code: doc.code,
      version: doc.version,
      isCurrent: doc.isCurrent,
      roleIds: [...doc.roleIds],
    };
  }

  async versionExists(code: string, version: string): Promise<boolean> {
    return this.documents.some((d) => d.code === code && d.version === version);
  }

  async resolveActiveRoleIds(
    roleCodes: readonly string[],
  ): Promise<{ ids: bigint[]; missing: string[] }> {
    const ids: bigint[] = [];
    const missing: string[] = [];
    for (const code of roleCodes) {
      const id = this.activeRoles.get(code.toUpperCase());
      if (id === undefined) missing.push(code);
      else ids.push(id);
    }
    return { ids, missing };
  }

  async retireDocument(documentId: bigint): Promise<void> {
    const doc = this.documents.find((d) => d.id === documentId);
    if (doc) doc.isCurrent = false;
    for (const chunk of this.chunks) {
      if (chunk.procedureDocumentId === documentId) chunk.isActive = false;
    }
  }

  async createPublishedDocument(
    data: CreatePublishedProcedureData,
  ): Promise<ProcedureVersionRow> {
    const id = this.nextDocId++;
    const publicId = randomUUID();
    const publishedAt = new Date();
    const author = this.activeUsers.get(data.publishedBy)?.fullName ?? 'Autor';
    const doc: FakeProcedureDoc = {
      id,
      publicId,
      code: data.code,
      title: data.title,
      docType: data.docType,
      contentMarkdown: data.contentMarkdown,
      version: data.version,
      publishedByName: author,
      publishedAt,
      isCurrent: true,
      replacesDocumentId: data.replacesDocumentId,
      roleIds: [...data.roleIds],
    };
    this.documents.push(doc);
    return {
      id,
      publicId,
      code: doc.code,
      title: doc.title,
      docType: doc.docType,
      version: doc.version,
      publishedByName: doc.publishedByName,
      publishedAt: doc.publishedAt,
      isCurrent: true,
      replacesDocumentId: data.replacesDocumentId,
      roleCodes: data.roleIds.map((rid) => this.roleCodeById(rid)).sort(),
    };
  }

  async listHistoryByCode(code: string): Promise<ProcedureVersionRow[]> {
    return this.documents
      .filter((d) => d.code === code)
      .sort(
        (a, b) =>
          b.publishedAt.getTime() - a.publishedAt.getTime() ||
          Number(b.id - a.id),
      )
      .map((d) => ({
        id: d.id,
        publicId: d.publicId,
        code: d.code,
        title: d.title,
        docType: d.docType,
        version: d.version,
        publishedByName: d.publishedByName,
        publishedAt: d.publishedAt,
        isCurrent: d.isCurrent,
        replacesDocumentId: d.replacesDocumentId ?? null,
        roleCodes: d.roleIds.map((rid) => this.roleCodeById(rid)).sort(),
      }));
  }

  async findActiveUser(
    userId: bigint,
  ): Promise<{ id: bigint; fullName: string } | null> {
    return this.activeUsers.get(userId) ?? null;
  }

  async findDocumentExists(
    documentId: bigint,
  ): Promise<{
    id: bigint;
    publicId: string;
    code: string;
    version: string;
    isCurrent: boolean;
  } | null> {
    const doc = this.documents.find((d) => d.id === documentId);
    if (!doc) return null;
    return {
      id: doc.id,
      publicId: doc.publicId,
      code: doc.code,
      version: doc.version,
      isCurrent: doc.isCurrent,
    };
  }

  async findPracticeByPublicId(
    publicId: string,
  ): Promise<SupervisedPracticeRow | null> {
    return this.practices.find((p) => p.publicId === publicId) ?? null;
  }

  async createSupervisedPractice(
    data: CreateSupervisedPracticeData,
  ): Promise<SupervisedPracticeRow> {
    const id = this.nextPracticeId++;
    const doc = this.documents.find((d) => d.id === data.procedureDocumentId)!;
    const row: SupervisedPracticeRow = {
      id,
      publicId: data.publicId,
      traineeUserId: data.traineeUserId,
      traineeName:
        this.activeUsers.get(data.traineeUserId)?.fullName ?? 'Trainee',
      supervisorUserId: data.supervisorUserId,
      supervisorName:
        this.activeUsers.get(data.supervisorUserId)?.fullName ?? 'Supervisor',
      procedureDocumentId: data.procedureDocumentId,
      documentCode: doc.code,
      documentTitle: doc.title,
      documentVersion: doc.version,
      result: data.result,
      notes: data.notes,
      practicedAt: new Date(),
    };
    this.practices.push(row);
    return row;
  }

  async listSupervisedPractices(
    traineeUserId: bigint | undefined,
    page: { skip: number; take: number },
  ): Promise<SupervisedPracticeRow[]> {
    return this.practices
      .filter(
        (p) => traineeUserId === undefined || p.traineeUserId === traineeUserId,
      )
      .sort(
        (a, b) =>
          b.practicedAt.getTime() - a.practicedAt.getTime() ||
          Number(b.id - a.id),
      )
      .slice(page.skip, page.skip + page.take);
  }
}
