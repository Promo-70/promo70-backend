import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Mutation, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { CancelSaleService } from './cancel-sale.service.js';
import { CancelSaleInput, CancelSalePayload } from './sales.types.js';

type GqlContext = Parameters<typeof auditActor>[1];

/** Annulment of confirmed sales (GC-10). Needs sales.order.cancel (src/rbac/rules.ts). */
@Resolver()
export class SalesResolver {
  constructor(private readonly cancelSales: CancelSaleService) {}

  @Mutation(() => CancelSalePayload, {
    description:
      'Annuls a confirmed sale with a reason: stock back through the inventory, reservations released, credit note for what was collected at the original rate, credit balance written off. All or nothing; repeating it returns the same result',
  })
  cancelSale(
    @Args('input', { type: () => CancelSaleInput }) input: CancelSaleInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.cancelSales.cancel(input, auditActor(user, ctx));
  }
}
