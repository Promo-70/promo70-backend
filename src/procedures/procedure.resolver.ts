import { Args, Context, Int, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/auth.repository.js';
import { requestTraceId } from '../common/audit.js';
import { SalesChannel } from '../graphql/generated/enums.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import { ProcedureService } from './procedure.service.js';
import {
  ProcedureAssistantAnswer,
  ProcedureDocumentDetail,
  ProcedureDocumentFilter,
  ProcedureDocumentSummary,
} from './procedure.types.js';

type GraphQLRequestContext = {
  req?: { headers?: Record<string, string | string[] | undefined> };
};

@Resolver()
export class ProcedureResolver {
  constructor(
    private readonly procedures: ProcedureService,
    private readonly rbac: RbacService,
  ) {}

  private async canManage(user: AuthUser): Promise<boolean> {
    const permissions = await this.rbac.loadUserPermissions(user.publicId);
    return hasAnyPermission(permissions, ['procedures.document.manage']);
  }

  @Query(() => [ProcedureDocumentSummary], {
    name: 'procedureDocuments',
    description:
      'Lists current procedures, technical cases, and training guides authorized for the signed-in user roles (TH-01).',
  })
  async procedureDocuments(
    @CurrentUser() user: AuthUser,
    @Args('filter', { type: () => ProcedureDocumentFilter, nullable: true })
    filter?: ProcedureDocumentFilter | null,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true, description: 'Default 50, maximum 500' })
    take?: number | null,
  ): Promise<ProcedureDocumentSummary[]> {
    const manage = await this.canManage(user);
    return this.procedures.list(user.id, manage, filter, skip, take);
  }

  @Query(() => ProcedureDocumentDetail, {
    name: 'procedureDocument',
    description:
      'Returns the full Markdown content of an authorized current procedure document, or NOT_FOUND if missing or restricted (TH-01).',
  })
  async procedureDocument(
    @CurrentUser() user: AuthUser,
    @Args('id', { type: () => BigIntScalar }) id: bigint,
  ): Promise<ProcedureDocumentDetail> {
    const manage = await this.canManage(user);
    return this.procedures.detail(user.id, manage, id);
  }

  @Query(() => ProcedureAssistantAnswer, {
    name: 'askProcedureAssistant',
    description:
      'Queries the internal assistant scoped to the procedure documents authorized for the signed-in user (TH-01).',
  })
  async askProcedureAssistant(
    @CurrentUser() user: AuthUser,
    @Args('text', { type: () => String }) text: string,
    @Args('channel', { type: () => SalesChannel, nullable: true }) channel?: SalesChannel | null,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<ProcedureAssistantAnswer> {
    const manage = await this.canManage(user);
    const acceptLang = ctx?.req?.headers?.['accept-language'];
    const rawLang = Array.isArray(acceptLang) ? acceptLang[0] : acceptLang;
    const locale = rawLang?.toLowerCase().startsWith('en') ? 'en' : 'es';
    return this.procedures.askAssistant({
      userId: user.id,
      canManage: manage,
      text,
      locale,
      traceId: requestTraceId(ctx),
      channel: channel ?? SalesChannel.WEB,
    });
  }
}
