import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import {
  CashClosingService,
  type CashClosingCaller,
} from './cash-closing.service.js';
import {
  CashClosingPreview,
  CashClosingReport,
  ConfirmCashClosingInput,
} from './cash-closing.types.js';

type GqlContext = Parameters<typeof auditActor>[1];

@Resolver(() => CashClosingReport)
export class CashClosingResolver {
  constructor(
    private readonly service: CashClosingService,
    private readonly rbac: RbacService,
  ) {}

  @Mutation(() => CashClosingPreview, {
    description:
      'Moves an OPEN POS session to CLOSING_CONTROL and returns expected amounts per currency and payment method (AF-05)',
  })
  async startCashClosing(
    @Args('posSessionPublicId', { type: () => String })
    posSessionPublicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ): Promise<CashClosingPreview> {
    return this.service.startCashClosing(
      posSessionPublicId,
      await this.caller(user, ctx),
    );
  }

  @Mutation(() => CashClosingReport, {
    description:
      'Confirms a cash closing from CLOSING_CONTROL; requires management authorization with reason when differences exceed tolerance (AF-05)',
  })
  async confirmCashClosing(
    @Args('input', { type: () => ConfirmCashClosingInput })
    input: ConfirmCashClosingInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ): Promise<CashClosingReport> {
    return this.service.confirmCashClosing(input, await this.caller(user, ctx));
  }

  @Query(() => CashClosingReport, {
    description:
      'Returns the cash closing report per currency and payment method with authorization details (AF-05)',
  })
  cashClosingReport(
    @Args('posSessionPublicId', { type: () => String })
    posSessionPublicId: string,
  ): Promise<CashClosingReport> {
    return this.service.cashClosingReport(posSessionPublicId);
  }

  private async caller(
    user: AuthUser,
    ctx: GqlContext,
  ): Promise<CashClosingCaller> {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user,
    );
    return {
      actor: auditActor(user, ctx),
      canAuthorize: hasAnyPermission(granted, [
        'cashclosing.difference.authorize',
      ]),
    };
  }
}
