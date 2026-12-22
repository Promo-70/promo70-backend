import { randomUUID } from 'node:crypto';
import {
  canAccessProcedureDocument,
  type AuthorizedChunkRecord,
  type ValidatedProcedureFilter,
} from '../procedure.rules.js';
import type {
  AccessibleProcedureRef,
  NewProcedureAssistantQuery,
  ProcedureDocumentDetailRow,
  ProcedureDocumentSummaryRow,
  ProcedureRepository,
} from '../procedure.repository.js';

export interface FakeProcedureDoc extends ProcedureDocumentDetailRow {
  isCurrent: boolean;
  roleIds: bigint[];
}

export interface FakeKnowledgeChunk {
  publicId: string;
  procedureDocumentId: bigint;
  isActive: boolean;
  page: number | null;
  section: string | null;
}

/** In-memory ProcedureRepository for unit tests (TH-01 RT-06). */
export class FakeProcedureRepository implements ProcedureRepository {
  userRoles = new Map<bigint, bigint[]>();
  documents: FakeProcedureDoc[] = [];
  chunks: FakeKnowledgeChunk[] = [];
  recordedQueries: Array<NewProcedureAssistantQuery & { publicId: string }> = [];

  private roleSetOf(userId: bigint): Set<bigint> {
    return new Set(this.userRoles.get(userId) ?? []);
  }

  private accessibleDocs(userId: bigint, canManage: boolean): FakeProcedureDoc[] {
    const roles = this.roleSetOf(userId);
    return this.documents.filter((d) => canAccessProcedureDocument(d, roles, canManage));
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
      .filter((d) => (!filter.docType || d.docType === filter.docType))
      .filter((d) => (!code || d.code.toLowerCase().includes(code)))
      .filter(
        (d) =>
          !search ||
          d.title.toLowerCase().includes(search) ||
          d.contentMarkdown.toLowerCase().includes(search),
      )
      .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime() || Number(b.id - a.id))
      .slice(page.skip, page.skip + page.take)
      .map(({ isCurrent: _c, roleIds: _r, contentMarkdown: _m, ...summary }) => summary);
  }

  async findAccessibleById(
    userId: bigint,
    canManage: boolean,
    id: bigint,
  ): Promise<ProcedureDocumentDetailRow | null> {
    const found = this.accessibleDocs(userId, canManage).find((d) => d.id === id);
    if (!found) return null;
    const { isCurrent: _c, roleIds: _r, ...detail } = found;
    return detail;
  }

  async findAccessibleDocumentRefs(
    userId: bigint,
    canManage: boolean,
  ): Promise<AccessibleProcedureRef[]> {
    return this.accessibleDocs(userId, canManage).map(({ id, publicId, code, title, version }) => ({
      id,
      publicId,
      code,
      title,
      version,
    }));
  }

  async findActiveChunksByPublicIds(
    chunkPublicIds: readonly string[],
    allowedDocumentIds: readonly bigint[],
  ): Promise<AuthorizedChunkRecord[]> {
    const allowedSet = new Set(allowedDocumentIds);
    const idSet = new Set(chunkPublicIds);
    const result: AuthorizedChunkRecord[] = [];
    for (const chunk of this.chunks) {
      if (!chunk.isActive || !idSet.has(chunk.publicId) || !allowedSet.has(chunk.procedureDocumentId)) {
        continue;
      }
      const doc = this.documents.find((d) => d.id === chunk.procedureDocumentId && d.isCurrent);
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

  async recordAssistantQuery(data: NewProcedureAssistantQuery): Promise<{ publicId: string }> {
    const publicId = randomUUID();
    this.recordedQueries.push({ ...data, publicId });
    return { publicId };
  }
}
