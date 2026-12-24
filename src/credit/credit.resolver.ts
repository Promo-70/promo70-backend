import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { Partner } from '../graphql/generated/models.js';
import { CreditService } from './credit.service.js';
import {
  CustomerCreditStatus,
  SetCustomerCreditInput,
} from './credit.types.js';

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Customer credit rules (AF-01): credit.limit.update to assign/change limits and terms,
 * credit.status.read to inspect a customer's credit status. Rules live in `src/rbac/rules.ts`.
 */
@Resolver(() => CustomerCreditStatus)
export class CreditResolver {
  constructor(private readonly service: CreditService) {}

  @Mutation(() => Partner, {
    description:
      'Assigns or updates a customer credit limit and payment term, recording old/new values and reason in AuditLog (AF-01)',
  })
  setCustomerCredit(
    @Args('input', { type: () => SetCustomerCreditInput })
    input: SetCustomerCreditInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.setCustomerCredit(input, auditActor(user, ctx));
  }

  @Query(() => CustomerCreditStatus, {
    description:
      'Returns the customer credit limit, current balance, available credit, and active payment term (AF-01)',
  })
  creditStatus(
    @Args('partnerPublicId', { type: () => String }) partnerPublicId: string,
  ) {
    return this.service.creditStatus(partnerPublicId);
  }
}
