import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import {
  AUDIT_RECORDER,
  toJson,
  type AuditActor,
  type AuditEntry,
  type AuditRecorder,
} from '../common/audit.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  AuthorizedChunkRecord,
  ValidatedProcedureFilter,
} from './procedure.rules.js';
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
} from './procedure.repository.js';

@Injectable()
export class PrismaProcedureRepository implements ProcedureRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly txService: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  private async activeRoleIds(userId: bigint): Promise<bigint[]> {
    const rows = await this.prisma.userRole.findMany({
      where: { userId, role: { isActive: true } },
      select: { roleId: true },
    });
    return rows.map((r) => r.roleId);
  }

  private accessWhere(
    roleIds: bigint[],
    canManage: boolean,
  ): Prisma.ProcedureDocumentWhereInput {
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
      ...(filter.code
        ? { code: { contains: filter.code, mode: 'insensitive' } }
        : {}),
      ...(filter.search
        ? {
            OR: [
              { title: { contains: filter.search, mode: 'insensitive' } },
              {
                contentMarkdown: {
                  contains: filter.search,
                  mode: 'insensitive',
                },
              },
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

  async recordAssistantQuery(
    data: NewProcedureAssistantQuery,
  ): Promise<{ publicId: string }> {
    const row = await this.prisma.assistantQuery.create({
      data: {
        userId: data.userId,
        channel: data.channel,
        inputType: 'TEXT',
        inputText: data.inputText,
        interpretation: toJson(
          data.interpretation as object | null | undefined,
        ),
        status: data.status,
        candidates: toJson(data.candidates as object | null | undefined),
        traceId: data.traceId.slice(0, 64),
        responseMs: data.responseMs,
      },
      select: { publicId: true },
    });
    return row;
  }

  runInTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.txService.run(fn);
  }

  async recordAudit(
    actor: AuditActor,
    entry: AuditEntry,
    tx: Tx,
  ): Promise<void> {
    await this.audit.record(actor, entry, tx);
  }

  async lockCurrentByCode(
    code: string,
    tx: Tx,
  ): Promise<ReplacedProcedureTarget | null> {
    // Serializes publications of the same code even when no current row exists yet
    // (FOR UPDATE alone locks nothing for the first version).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`procedure:${code}`}))`;
    const locked = await tx.$queryRaw<Array<{ id: bigint }>>`
      SELECT id FROM "ProcedureDocument" WHERE code = ${code} AND is_current = true FOR UPDATE
    `;
    if (locked.length === 0) return null;
    return this.findByIdForReplace(locked[0].id, tx);
  }

  async findByIdForReplace(
    id: bigint,
    tx: Tx,
  ): Promise<ReplacedProcedureTarget | null> {
    const row = await tx.procedureDocument.findUnique({
      where: { id },
      select: {
        id: true,
        publicId: true,
        code: true,
        version: true,
        isCurrent: true,
        procedureRoleAccesses: { select: { roleId: true } },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      publicId: row.publicId,
      code: row.code,
      version: row.version,
      isCurrent: row.isCurrent,
      roleIds: row.procedureRoleAccesses.map((r) => r.roleId),
    };
  }

  async versionExists(code: string, version: string, tx: Tx): Promise<boolean> {
    const count = await tx.procedureDocument.count({
      where: { code, version },
    });
    return count > 0;
  }

  async resolveActiveRoleIds(
    roleCodes: readonly string[],
    tx: Tx,
  ): Promise<{ ids: bigint[]; missing: string[] }> {
    if (roleCodes.length === 0) return { ids: [], missing: [] };
    const roles = await tx.role.findMany({
      where: { code: { in: [...roleCodes] }, isActive: true },
      select: { id: true, code: true },
    });
    const byCode = new Map(roles.map((r) => [r.code.toUpperCase(), r.id]));
    const ids: bigint[] = [];
    const missing: string[] = [];
    for (const code of roleCodes) {
      const id = byCode.get(code.toUpperCase());
      if (id === undefined) missing.push(code);
      else ids.push(id);
    }
    return { ids, missing };
  }

  async retireDocument(documentId: bigint, tx: Tx): Promise<void> {
    await tx.procedureDocument.update({
      where: { id: documentId },
      data: { isCurrent: false },
    });
    await tx.knowledgeChunk.updateMany({
      where: { procedureDocumentId: documentId, isActive: true },
      data: { isActive: false },
    });
  }

  async createPublishedDocument(
    data: CreatePublishedProcedureData,
    tx: Tx,
  ): Promise<ProcedureVersionRow> {
    const row = await tx.procedureDocument.create({
      data: {
        code: data.code,
        title: data.title,
        docType: data.docType,
        contentMarkdown: data.contentMarkdown,
        version: data.version,
        isCurrent: true,
        publishedBy: data.publishedBy,
        replacesDocumentId: data.replacesDocumentId,
        ...(data.roleIds.length > 0
          ? {
              procedureRoleAccesses: {
                create: data.roleIds.map((roleId) => ({ roleId })),
              },
            }
          : {}),
      },
      select: {
        id: true,
        publicId: true,
        code: true,
        title: true,
        docType: true,
        version: true,
        isCurrent: true,
        replacesDocumentId: true,
        publishedAt: true,
        publishedByUser: { select: { fullName: true } },
        procedureRoleAccesses: { select: { role: { select: { code: true } } } },
      },
    });
    return {
      id: row.id,
      publicId: row.publicId,
      code: row.code,
      title: row.title,
      docType: row.docType,
      version: row.version,
      isCurrent: row.isCurrent,
      replacesDocumentId: row.replacesDocumentId,
      publishedByName: row.publishedByUser.fullName,
      publishedAt: row.publishedAt,
      roleCodes: row.procedureRoleAccesses.map((r) => r.role.code).sort(),
    };
  }

  async listHistoryByCode(code: string): Promise<ProcedureVersionRow[]> {
    const rows = await this.prisma.procedureDocument.findMany({
      where: { code },
      orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        publicId: true,
        code: true,
        title: true,
        docType: true,
        version: true,
        isCurrent: true,
        replacesDocumentId: true,
        publishedAt: true,
        publishedByUser: { select: { fullName: true } },
        procedureRoleAccesses: { select: { role: { select: { code: true } } } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      publicId: row.publicId,
      code: row.code,
      title: row.title,
      docType: row.docType,
      version: row.version,
      isCurrent: row.isCurrent,
      replacesDocumentId: row.replacesDocumentId,
      publishedByName: row.publishedByUser.fullName,
      publishedAt: row.publishedAt,
      roleCodes: row.procedureRoleAccesses.map((r) => r.role.code).sort(),
    }));
  }

  async findActiveUser(
    userId: bigint,
    tx: Tx,
  ): Promise<{ id: bigint; fullName: string } | null> {
    return tx.user.findFirst({
      where: { id: userId, isActive: true },
      select: { id: true, fullName: true },
    });
  }

  async findDocumentExists(
    documentId: bigint,
    tx: Tx,
  ): Promise<{
    id: bigint;
    publicId: string;
    code: string;
    version: string;
    isCurrent: boolean;
  } | null> {
    return tx.procedureDocument.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        publicId: true,
        code: true,
        version: true,
        isCurrent: true,
      },
    });
  }

  async findPracticeByPublicId(
    publicId: string,
    tx: Tx,
  ): Promise<SupervisedPracticeRow | null> {
    const row = await tx.supervisedPractice.findUnique({
      where: { publicId },
      select: PRACTICE_SELECT,
    });
    return row ? toPracticeRow(row) : null;
  }

  async createSupervisedPractice(
    data: CreateSupervisedPracticeData,
    tx: Tx,
  ): Promise<SupervisedPracticeRow> {
    const row = await tx.supervisedPractice.create({
      data: {
        publicId: data.publicId,
        traineeUserId: data.traineeUserId,
        supervisorUserId: data.supervisorUserId,
        procedureDocumentId: data.procedureDocumentId,
        result: data.result,
        observations: data.notes,
      },
      select: PRACTICE_SELECT,
    });
    return toPracticeRow(row);
  }

  async listSupervisedPractices(
    traineeUserId: bigint | undefined,
    page: { skip: number; take: number },
  ): Promise<SupervisedPracticeRow[]> {
    const rows = await this.prisma.supervisedPractice.findMany({
      where: traineeUserId !== undefined ? { traineeUserId } : {},
      orderBy: [{ practicedAt: 'desc' }, { id: 'desc' }],
      skip: page.skip,
      take: page.take,
      select: PRACTICE_SELECT,
    });
    return rows.map(toPracticeRow);
  }
}

const PRACTICE_SELECT = {
  id: true,
  publicId: true,
  traineeUserId: true,
  supervisorUserId: true,
  procedureDocumentId: true,
  result: true,
  observations: true,
  practicedAt: true,
  traineeUser: { select: { fullName: true } },
  supervisorUser: { select: { fullName: true } },
  procedureDocument: { select: { code: true, title: true, version: true } },
} satisfies Prisma.SupervisedPracticeSelect;

function toPracticeRow(
  row: Prisma.SupervisedPracticeGetPayload<{ select: typeof PRACTICE_SELECT }>,
): SupervisedPracticeRow {
  return {
    id: row.id,
    publicId: row.publicId,
    traineeUserId: row.traineeUserId,
    traineeName: row.traineeUser.fullName,
    supervisorUserId: row.supervisorUserId,
    supervisorName: row.supervisorUser.fullName,
    procedureDocumentId: row.procedureDocumentId,
    documentCode: row.procedureDocument.code,
    documentTitle: row.procedureDocument.title,
    documentVersion: row.procedureDocument.version,
    result: row.result,
    notes: row.observations,
    practicedAt: row.practicedAt,
  };
}
