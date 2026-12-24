import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { POS, POSSession } from '../graphql/generated/models.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import { PosService } from './pos.service.js';
import {
  CreatePosInput,
  OpenPosSessionInput,
  PosSessionFilter,
  UpdatePosInput,
} from './pos.types.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

/** POS terminals and session opening (AF-05); protected by src/rbac/rules.ts. */
@Resolver()
export class PosResolver {
  constructor(
    private readonly service: PosService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => [POS], {
    description: 'POS terminals (tills), by code; filter by isActive (AF-05)',
  })
  posTerminals(
    @Args('isActive', { type: () => Boolean, nullable: true })
    isActive?: boolean | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.list(isActive, skip, take);
  }

  @Mutation(() => POS, {
    description:
      'Creates a POS terminal on an active warehouse. Code taken answers CONFLICT. Audited (AF-05)',
  })
  createPos(
    @Args('input', { type: () => CreatePosInput }) input: CreatePosInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.create(input, auditActor(user, ctx));
  }

  @Mutation(() => POS, {
    description:
      'Changes name, warehouse or isActive of a POS; warehouse and deactivation are refused while it has a running session. Audited (AF-05)',
  })
  updatePos(
    @Args('publicId', { type: () => String }) publicId: string,
    @Args('input', { type: () => UpdatePosInput }) input: UpdatePosInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.update(publicId, input, auditActor(user, ctx));
  }

  @Mutation(() => POSSession, {
    description:
      'The signed-in cashier opens a session on an active POS: one running session per POS and per cashier (CONFLICT otherwise); repeating it returns the open session. Its id is the posSessionId of createCounterOrder. Audited (AF-05)',
  })
  openPosSession(
    @Args('input', { type: () => OpenPosSessionInput })
    input: OpenPosSessionInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.openSession(input, auditActor(user, ctx));
  }

  @Query(() => POSSession, {
    nullable: true,
    description:
      "The signed-in cashier's running session (OPEN or CLOSING_CONTROL), or null (AF-05)",
  })
  myOpenPosSession(@CurrentUser() user: AuthUser, @Context() ctx: GqlContext) {
    return this.service.myOpenSession(auditActor(user, ctx));
  }

  @Query(() => [POSSession], {
    description:
      "POS sessions, newest first, with filters (AF-05). Without cashclosing.report.read (a cashier) only the caller's own sessions are listed",
  })
  async posSessions(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('filter', { type: () => PosSessionFilter, nullable: true })
    filter?: PosSessionFilter | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user,
    );
    return this.service.sessions(filter, skip, take, {
      userId: user.id,
      canReadAll: hasAnyPermission(granted, ['cashclosing.report.read']),
    });
  }
}
