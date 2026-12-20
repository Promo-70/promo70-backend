import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { Rate } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { RateService } from './rate.service.js';
import {
  CurrentRate,
  RateRegistration,
  RegisterRateInput,
  UpdateRateInput,
} from './rate.types.js';

type GqlContext = Parameters<typeof auditActor>[1];
const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

/**
 * Official USD to VES rate (GC-01): read from the BCV every hour, or registered, corrected and deleted by
 * hand when the page is down or changed. A rate used by a document cannot be changed or deleted.
 * Access rules live in `src/rbac/rules.ts`; `currentRate` is public (`src/rbac/public-routes.ts`).
 */
@Resolver()
export class OfficialRateResolver {
  constructor(private readonly service: RateService) {}

  @Query(() => CurrentRate, {
    nullable: true,
    description: 'Public. Rate in force now; null until one is registered',
  })
  async currentRate(): Promise<CurrentRate | null> {
    const rate = await this.service.current();
    return (
      rate && {
        rateValue: rate.rateValue.toString(),
        effectiveDate: rate.effectiveDate,
      }
    );
  }

  @Query(() => [Rate], {
    description: 'History, newest first, future rates included',
  })
  rates(@Args('skip', SKIP) skip?: number, @Args('take', TAKE) take?: number) {
    return this.service.list(skip, take);
  }

  @Mutation(() => RateRegistration, {
    description:
      'Registers a rate by hand. Audited; the same value for the same date changes nothing',
  })
  registerRate(
    @Args('input', { type: () => RegisterRateInput }) input: RegisterRateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.service.register(input, auditActor(user, ctx));
  }

  @Mutation(() => RateRegistration, {
    description:
      'Reads the rate published on www.bcv.org.ve now (it also runs every hour on its own) and registers it',
  })
  syncBcvRate(
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.service.syncFromBcv(auditActor(user, ctx));
  }

  @Mutation(() => Rate, {
    description:
      'Corrects a rate typed or read wrong. Audited. CONFLICT once a sale, purchase, invoice or payment uses it',
  })
  updateRate(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('input', { type: () => UpdateRateInput }) input: UpdateRateInput,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.service.update(id, input, auditActor(user, ctx));
  }

  @Mutation(() => Rate, {
    description:
      'Deletes a rate registered by mistake. Audited. CONFLICT once a document uses it',
  })
  deleteRate(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @CurrentUser() user: AuthUser | null,
    @Context() ctx: GqlContext,
  ) {
    return this.service.delete(id, auditActor(user, ctx));
  }
}
