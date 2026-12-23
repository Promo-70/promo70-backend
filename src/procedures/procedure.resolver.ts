import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor, requestTraceId } from '../common/audit.js';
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
  ProcedureVersionSummary,
  PublishProcedureDocumentInput,
  RecordSupervisedPracticeInput,
  SupervisedPracticeView,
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

  /** Uses the permissions the RBAC engine already loaded for this request (one lookup per request). */
  private async can(
    user: AuthUser,
    ctx: GraphQLRequestContext | undefined,
    permission: string,
  ): Promise<boolean> {
    const permissions = await this.rbac.getPermissionsForContext(
      (ctx ?? {}) as object,
      user,
    );
    return hasAnyPermission(permissions, [permission]);
  }

  private canManage(
    user: AuthUser,
    ctx: GraphQLRequestContext | undefined,
  ): Promise<boolean> {
    return this.can(user, ctx, 'procedures.document.manage');
  }

  private canReadAllPractices(
    user: AuthUser,
    ctx: GraphQLRequestContext | undefined,
  ): Promise<boolean> {
    return this.can(user, ctx, 'procedures.practice.read');
  }

  @Query(() => [ProcedureDocumentSummary], {
    name: 'procedureDocuments',
    description:
      'Lists current procedures, technical cases, and training guides authorized for the signed-in user roles (TH-01).',
  })
  async procedureDocuments(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GraphQLRequestContext,
    @Args('filter', { type: () => ProcedureDocumentFilter, nullable: true })
    filter?: ProcedureDocumentFilter | null,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', {
      type: () => Int,
      nullable: true,
      description: 'Default 50, maximum 500',
    })
    take?: number | null,
  ): Promise<ProcedureDocumentSummary[]> {
    const manage = await this.canManage(user, ctx);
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
    @Context() ctx: GraphQLRequestContext,
  ): Promise<ProcedureDocumentDetail> {
    const manage = await this.canManage(user, ctx);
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
    @Args('channel', { type: () => SalesChannel, nullable: true })
    channel?: SalesChannel | null,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<ProcedureAssistantAnswer> {
    const manage = await this.canManage(user, ctx);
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

  @Mutation(() => ProcedureVersionSummary, {
    name: 'publishProcedureDocument',
    description:
      'Publishes a new procedure document version or replaces an existing one, retiring the previous current version (TH-02).',
  })
  async publishProcedureDocument(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => PublishProcedureDocumentInput })
    input: PublishProcedureDocumentInput,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<ProcedureVersionSummary> {
    return this.procedures.publishDocument(auditActor(user, ctx), input);
  }

  @Query(() => [ProcedureVersionSummary], {
    name: 'procedureDocumentHistory',
    description:
      'Lists all versions (current and retired) of a procedure document code. Requires procedures.document.manage (TH-02).',
  })
  async procedureDocumentHistory(
    @Args('code', { type: () => String }) code: string,
  ): Promise<ProcedureVersionSummary[]> {
    return this.procedures.history(code);
  }

  @Mutation(() => SupervisedPracticeView, {
    name: 'recordSupervisedPractice',
    description:
      'Records an immutable supervised practice evaluation for a trainee (append-only, TH-02).',
  })
  async recordSupervisedPractice(
    @CurrentUser() user: AuthUser,
    @Args('input', { type: () => RecordSupervisedPracticeInput })
    input: RecordSupervisedPracticeInput,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<SupervisedPracticeView> {
    return this.procedures.recordPractice(auditActor(user, ctx), input);
  }

  @Query(() => [SupervisedPracticeView], {
    name: 'supervisedPractices',
    description:
      'Lists supervised practices. Workers see only their own; supervisors/GERENTE see all (TH-02).',
  })
  async supervisedPractices(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GraphQLRequestContext,
    @Args('traineeUserId', { type: () => BigIntScalar, nullable: true })
    traineeUserId?: bigint | null,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', {
      type: () => Int,
      nullable: true,
      description: 'Default 50, maximum 500',
    })
    take?: number | null,
  ): Promise<SupervisedPracticeView[]> {
    const readAll = await this.canReadAllPractices(user, ctx);
    return this.procedures.listPractices(
      user.id,
      readAll,
      traineeUserId,
      skip,
      take,
    );
  }
}
