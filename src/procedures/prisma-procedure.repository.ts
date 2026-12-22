import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { toJson } from '../common/audit.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthorizedChunkRecord, ValidatedProcedureFilter } from './procedure.rules.js';
import type {
  AccessibleProcedureRef,
  NewProcedureAssistantQuery,
  ProcedureDocumentDetailRow,
  ProcedureDocumentSummaryRow,
  ProcedureRepository,
} from './procedure.repository.js';

@Injectable()
export class PrismaProcedureRepository implements ProcedureRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async activeRoleIds(userId: bigint): Promise<bigint[]> {
    const rows = await this.prisma.userRole.findMany({
      where: { userId, role: { isActive: true } },
      select: { roleId: true },
    });
    return rows.map((r) => r.roleId);
  }

  private accessWhere(roleIds: bigint[], canManage: boolean): Prisma.ProcedureDocumentWhereInput {
    if (canManage) {
      return { isCurrent: true };
    }
    if (roleIds.length === 0) {
      // No active roles -> matches nothing
      return { id: -1n };
    }
    return {
      isCurrent: true,
      procedureRoleAccesses: {
        some: { roleId: { in: roleIds } },
      },
    };
  }

  async listAccessible(
    userId: bigint,
    canManage: boolean,
    filter: ValidatedProcedureFilter,
    page: { skip: number; take: number },
  ): Promise<ProcedureDocumentSummaryRow[]> {
    const roleIds = canManage ? [] : await this.activeRoleIds(userId);
    const where: Prisma.ProcedureDocumentWhereInput = {
      ...this.accessWhere(roleIds, canManage),
      ...(filter.docType ? { docType: filter.docType } : {}),
      ...(filter.code ? { code: { contains: filter.code, mode: 'insensitive' } } : {}),
      ...(filter.search
        ? {
            OR: [
              { title: { contains: filter.search, mode: 'insensitive' } },
              { contentMarkdown: { contains: filter.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const rows = await this.prisma.procedureDocument.findMany({
      where,
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      skip: page.skip,
      take: page.take,
      select: {
        id: true,
        publicId: true,
        code: true,
        title: true,
        docType: true,
        version: true,
        publishedAt: true,
        publishedByUser: { select: { fullName: true } },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      publicId: row.publicId,
      code: row.code,
      title: row.title,
      docType: row.docType,
      version: row.version,
      publishedByName: row.publishedByUser.fullName,
      publishedAt: row.publishedAt,
    }));
  }

  async findAccessibleById(
    userId: bigint,
    canManage: boolean,
    id: bigint,
  ): Promise<ProcedureDocumentDetailRow | null> {
    const roleIds = canManage ? [] : await this.activeRoleIds(userId);
    const row = await this.prisma.procedureDocument.findFirst({
      where: {
        id,
        ...this.accessWhere(roleIds, canManage),
      },
      select: {
        id: true,
        publicId: true,
        code: true,
        title: true,
        docType: true,
        contentMarkdown: true,
        version: true,
        publishedAt: true,
        publishedByUser: { select: { fullName: true } },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      publicId: row.publicId,
      code: row.code,
      title: row.title,
      docType: row.docType,
      contentMarkdown: row.contentMarkdown,
      version: row.version,
      publishedByName: row.publishedByUser.fullName,
      publishedAt: row.publishedAt,
    };
  }

  async findAccessibleDocumentRefs(
    userId: bigint,
    canManage: boolean,
  ): Promise<AccessibleProcedureRef[]> {
    const roleIds = canManage ? [] : await this.activeRoleIds(userId);
    return this.prisma.procedureDocument.findMany({
      where: this.accessWhere(roleIds, canManage),
      select: {
        id: true,
        publicId: true,
        code: true,
        title: true,
        version: true,
      },
    });
  }

  async findActiveChunksByPublicIds(
    chunkPublicIds: readonly string[],
    allowedDocumentIds: readonly bigint[],
  ): Promise<AuthorizedChunkRecord[]> {
    if (chunkPublicIds.length === 0 || allowedDocumentIds.length === 0) {
      return [];
    }
    const rows = await this.prisma.knowledgeChunk.findMany({
      where: {
        publicId: { in: [...chunkPublicIds] },
        isActive: true,
        procedureDocumentId: { in: [...allowedDocumentIds] },
        procedureDocument: { isCurrent: true },
      },
      select: {
        publicId: true,
        page: true,
        section: true,
        procedureDocument: {
          select: {
            id: true,
            publicId: true,
            code: true,
            title: true,
            version: true,
          },
        },
      },
    });

    const result: AuthorizedChunkRecord[] = [];
    for (const row of rows) {
      if (!row.procedureDocument) continue;
      result.push({
        knowledgeChunkPublicId: row.publicId,
        documentId: row.procedureDocument.id,
        documentPublicId: row.procedureDocument.publicId,
        code: row.procedureDocument.code,
        title: row.procedureDocument.title,
        version: row.procedureDocument.version,
        page: row.page ?? null,
        section: row.section ?? null,
      });
    }
    return result;
  }

  async recordAssistantQuery(data: NewProcedureAssistantQuery): Promise<{ publicId: string }> {
    const row = await this.prisma.assistantQuery.create({
      data: {
        userId: data.userId,
        channel: data.channel,
        inputType: 'TEXT',
        inputText: data.inputText,
        interpretation: toJson(data.interpretation as object | null | undefined),
        status: data.status,
        candidates: toJson(data.candidates as object | null | undefined),
        traceId: data.traceId.slice(0, 64),
        responseMs: data.responseMs,
      },
      select: { publicId: true },
    });
    return row;
  }
}
