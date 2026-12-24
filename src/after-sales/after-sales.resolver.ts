import { CurrentUser } from '@nestjs/authentication';
import {
  Args,
  Context,
  Int,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { WarrantyStatus } from '../graphql/generated/enums.js';
import { WarrantyClaim } from '../graphql/generated/models.js';
import { RbacService } from '../rbac/rbac.service.js';
import { hasAnyPermission } from '../rbac/wildcards.js';
import { WARRANTY_STATUS_LABELS } from './after-sales.rules.js';
import {
  AfterSalesService,
  type AfterSalesCaller,
} from './after-sales.service.js';
import {
  EvaluateWarrantyClaimInput,
  OpenWarrantyClaimInput,
  ReceiveWarrantyItemInput,
  ResolveWarrantyClaimInput,
} from './after-sales.types.js';
import { ClaimEvaluationService } from './claim-evaluation.service.js';

const SKIP = { type: () => Int, nullable: true };
const TAKE = {
  type: () => Int,
  nullable: true,
  description: 'Maximum 500; default 50',
};

type GqlContext = Parameters<typeof auditActor>[1];

@Resolver(() => WarrantyClaim)
export class AfterSalesResolver {
  constructor(
    private readonly service: AfterSalesService,
    private readonly evaluation: ClaimEvaluationService,
    private readonly rbac: RbacService,
  ) {}

  @Mutation(() => WarrantyClaim, {
    description:
      'Opens a post-sale warranty/return claim in UNDER_REVIEW linked to a confirmed sale line. Idempotent by publicId (SC-01)',
  })
  async openWarrantyClaim(
    @Args('input', { type: () => OpenWarrantyClaimInput })
    input: OpenWarrantyClaimInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.openWarrantyClaim(input, await this.caller(user, ctx));
  }

  @Mutation(() => WarrantyClaim, {
    description:
      'Receives a claimed part into a CUSTODY stock location via INCOMING_RETURN picking and moves claim to IN_CUSTODY. Idempotent by pickingPublicId (SC-02)',
  })
  receiveWarrantyItem(
    @Args('input', { type: () => ReceiveWarrantyItemInput })
    input: ReceiveWarrantyItemInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.evaluation.receiveWarrantyItem(input, auditActor(user, ctx));
  }

  @Mutation(() => WarrantyClaim, {
    description:
      'Records the verified technical cause of a warranty claim in custody without overwriting customerDeclaredReason (SC-02)',
  })
  evaluateWarrantyClaim(
    @Args('input', { type: () => EvaluateWarrantyClaimInput })
    input: EvaluateWarrantyClaimInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.evaluation.evaluateWarrantyClaim(input, auditActor(user, ctx));
  }

  @Mutation(() => WarrantyClaim, {
    description:
      'Resolves a warranty claim with CREDIT_NOTE (preserving original sale rate), REPLACEMENT, or REJECTED. Idempotent by creditNotePublicId (SC-02)',
  })
  resolveWarrantyClaim(
    @Args('input', { type: () => ResolveWarrantyClaimInput })
    input: ResolveWarrantyClaimInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.evaluation.resolveWarrantyClaim(input, auditActor(user, ctx));
  }

  @Query(() => [WarrantyClaim], {
    description: 'Post-sale warranty claims of the signed-in customer (SC-01)',
  })
  async myWarrantyClaims(
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.myWarrantyClaims(
      await this.caller(user, ctx),
      skip,
      take,
    );
  }

  @Query(() => WarrantyClaim, {
    description:
      'Returns a single warranty claim (own claim for customer, or any with aftersales.claim.read, SC-01)',
  })
  async warrantyClaim(
    @Args('publicId', { type: () => String }) publicId: string,
    @CurrentUser() user: AuthUser,
    @Context() ctx: GqlContext,
  ) {
    return this.service.warrantyClaim(publicId, await this.caller(user, ctx));
  }

  @Query(() => [WarrantyClaim], {
    description: 'Staff listing of warranty claims filtered by status (SC-01)',
  })
  warrantyClaims(
    @Args('status', { type: () => WarrantyStatus, nullable: true })
    status?: WarrantyStatus | null,
    @Args('skip', SKIP) skip?: number,
    @Args('take', TAKE) take?: number,
  ) {
    return this.service.warrantyClaims(status, skip, take);
  }

  @ResolveField(() => String, {
    description: 'Spanish label for the current warranty claim stage (RF-07)',
  })
  statusLabel(@Parent() claim: WarrantyClaim): string {
    return WARRANTY_STATUS_LABELS[claim.status] ?? claim.status;
  }

  private async caller(
    user: AuthUser,
    ctx: GqlContext,
  ): Promise<AfterSalesCaller> {
    const granted = await this.rbac.getPermissionsForContext(
      ctx as object,
      user,
    );
    return {
      actor: auditActor(user, ctx),
      partnerId: user.partnerId ?? null,
      canCreateAny: hasAnyPermission(granted, ['aftersales.claim.create']),
      canReadAny: hasAnyPermission(granted, ['aftersales.claim.read']),
    };
  }
}
