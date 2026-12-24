import { CurrentUser } from '@nestjs/authentication';
import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { validationError } from '../common/validation-error.js';
import { Partner } from '../graphql/generated/models.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import type { PartnerType } from '../graphql/generated/enums.js';
import { PARTNER_TYPES } from './partners.rules.js';
import { PartnersService, type Can } from './partners.service.js';
import {
  MyPartnerUpdateInput,
  PartnerCreateInput,
  PartnerFilter,
  PartnerUpdateInput,
} from './partners.types.js';

const ID = { type: () => BigIntScalar };
const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

/**
 * Customers and suppliers (GC-04). Access rules live in `src/rbac/rules.ts`: partners.partner.* for
 * staff, any signed-in user for their own record (myPartner, updateMyPartner).
 */
@Resolver(() => Partner)
export class PartnersResolver {
  constructor(
    private readonly service: PartnersService,
    private readonly rbac: RbacService,
  ) {}

  @Query(() => [Partner], { description: 'By name' })
  partners(
    @Args('filter', { type: () => PartnerFilter, nullable: true })
    filter?: PartnerFilter,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.list(toFilter(filter), skip, take);
  }

  @Query(() => Int)
  partnersCount(
    @Args('filter', { type: () => PartnerFilter, nullable: true })
    filter?: PartnerFilter,
  ) {
    return this.service.count(toFilter(filter));
  }

  @Query(() => Partner, { nullable: true })
  partner(@Args('id', ID) id: bigint) {
    return this.service.findById(id);
  }

  @Query(() => Partner, {
    nullable: true,
    description: 'The partner record of the signed-in user',
  })
  myPartner(@CurrentUser() user: AuthUser) {
    return this.service.mine(user.partnerId);
  }

  @Mutation(() => Partner, {
    description:
      'Audited. Credit limit, payment term and price list need partners.credit.update',
  })
  async createPartner(
    @Args('input', { type: () => PartnerCreateInput })
    input: PartnerCreateInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.create(
      input,
      auditActor(user, ctx),
      await this.can(user, ctx),
    );
  }

  @Mutation(() => Partner, {
    description:
      "Audited. Changing the type clears the fields of the side removed; refused while sales, purchases or a balance need it. A customer's credit limit and payment term change only with setCustomerCredit",
  })
  async updatePartner(
    @Args('id', ID) id: bigint,
    @Args('input', { type: () => PartnerUpdateInput })
    input: PartnerUpdateInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.update(
      id,
      input,
      auditActor(user, ctx),
      await this.can(user, ctx),
    );
  }

  @Mutation(() => Partner, {
    description:
      'Only when nothing refers to it (CONFLICT otherwise: deactivate it). Audited',
  })
  deletePartner(
    @Args('id', ID) id: bigint,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.delete(id, auditActor(user, ctx));
  }

  @Mutation(() => Partner, {
    description:
      'The signed-in user edits their own contact data, tax id and marketing consent. Audited',
  })
  updateMyPartner(
    @Args('input', { type: () => MyPartnerUpdateInput })
    input: MyPartnerUpdateInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.updateMine(
      user.partnerId,
      input,
      auditActor(user, ctx),
    );
  }

  private async can(user: AuthUser, ctx: GqlContext): Promise<Can> {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user,
    );
    return (permission) => hasAnyPermission(granted, [permission]);
  }
}

function toFilter(filter?: PartnerFilter) {
  const type = filter?.partnerType?.trim().toUpperCase();
  if (type && !(PARTNER_TYPES as readonly string[]).includes(type))
    throw validationError('partnerType', 'INVALID');
  return {
    partnerType: (type as PartnerType | undefined) ?? null,
    search: filter?.search ?? null,
    isActive: filter?.isActive ?? null,
  };
}
