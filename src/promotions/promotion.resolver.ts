import { Args, Context, Int, Mutation, Query, Resolver } from '@nestjs/graphql';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../auth/auth.repository.js';
import { auditActor } from '../common/audit.js';
import { BigIntScalar } from '../graphql/scalars.js';
import { ContactConsentService } from './contact-consent.service.js';
import { PromotionService } from './promotion.service.js';
import {
  ActivePromotion,
  AddPromotionLineInput,
  AdminPromotion,
  AdminPromotionLine,
  BusinessContact,
  CreatePromotionInput,
  MarketingConsentStatus,
  UpdatePromotionInput,
  UpdatePromotionLineInput,
} from './promotion.types.js';

type GraphQLRequestContext = {
  req?: { headers?: Record<string, string | string[] | undefined> };
};

@Resolver()
export class PromotionResolver {
  constructor(
    private readonly promotions: PromotionService,
    private readonly consent: ContactConsentService,
  ) {}

  @Query(() => [ActivePromotion], {
    name: 'activePromotions',
    description:
      'Public list of currently active promotions with USD/VES prices and discounts (SC-03).',
  })
  activePromotions(
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ): Promise<ActivePromotion[]> {
    return this.promotions.activePromotions(skip, take);
  }

  @Query(() => BusinessContact, {
    name: 'businessContact',
    nullable: true,
    description:
      'Public business contact information from SystemParameter BUSINESS_CONTACT_INFO (SC-03).',
  })
  businessContact(): Promise<BusinessContact | null> {
    return this.promotions.businessContact();
  }

  @Query(() => MarketingConsentStatus, {
    name: 'myMarketingConsent',
    description:
      'Current marketing contact consent status of the signed-in user (SC-03).',
  })
  myMarketingConsent(
    @CurrentUser() user: AuthUser,
  ): Promise<MarketingConsentStatus> {
    return this.consent.myMarketingConsent(user.id);
  }

  @Mutation(() => MarketingConsentStatus, {
    name: 'setMarketingConsent',
    description:
      'Accepts or withdraws commercial contact consent for the signed-in user Partner (SC-03).',
  })
  setMarketingConsent(
    @Args('accepts', { type: () => Boolean }) accepts: boolean,
    @CurrentUser() user: AuthUser,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<MarketingConsentStatus> {
    return this.consent.setMarketingConsent(accepts, auditActor(user, ctx));
  }

  @Query(() => [AdminPromotion], {
    name: 'promotions',
    description:
      'Lists all promotions (active, scheduled, expired, withdrawn) for backoffice (SC-03).',
  })
  promotionsList(
    @Args('skip', { type: () => Int, nullable: true }) skip?: number | null,
    @Args('take', { type: () => Int, nullable: true }) take?: number | null,
  ): Promise<AdminPromotion[]> {
    return this.promotions.list(skip, take);
  }

  @Query(() => AdminPromotion, {
    name: 'promotion',
    description:
      'Returns a single promotion and its lines for backoffice (SC-03).',
  })
  promotion(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
  ): Promise<AdminPromotion> {
    return this.promotions.findById(id);
  }

  @Mutation(() => AdminPromotion, { name: 'createPromotion' })
  createPromotion(
    @Args('input', { type: () => CreatePromotionInput })
    input: CreatePromotionInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<AdminPromotion> {
    return this.promotions.createPromotion(input, auditActor(user, ctx));
  }

  @Mutation(() => AdminPromotion, { name: 'updatePromotion' })
  updatePromotion(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('input', { type: () => UpdatePromotionInput })
    input: UpdatePromotionInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<AdminPromotion> {
    return this.promotions.updatePromotion(id, input, auditActor(user, ctx));
  }

  @Mutation(() => AdminPromotion, { name: 'withdrawPromotion' })
  withdrawPromotion(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @CurrentUser() user: AuthUser,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<AdminPromotion> {
    return this.promotions.withdrawPromotion(id, auditActor(user, ctx));
  }

  @Mutation(() => AdminPromotionLine, { name: 'addPromotionLine' })
  addPromotionLine(
    @Args('promotionId', { type: () => BigIntScalar }) promotionId: bigint,
    @Args('input', { type: () => AddPromotionLineInput })
    input: AddPromotionLineInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<AdminPromotionLine> {
    return this.promotions.addPromotionLine(
      promotionId,
      input,
      auditActor(user, ctx),
    );
  }

  @Mutation(() => AdminPromotionLine, { name: 'updatePromotionLine' })
  updatePromotionLine(
    @Args('lineId', { type: () => BigIntScalar }) lineId: bigint,
    @Args('input', { type: () => UpdatePromotionLineInput })
    input: UpdatePromotionLineInput,
    @CurrentUser() user: AuthUser,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<AdminPromotionLine> {
    return this.promotions.updatePromotionLine(
      lineId,
      input,
      auditActor(user, ctx),
    );
  }

  @Mutation(() => Boolean, { name: 'removePromotionLine' })
  removePromotionLine(
    @Args('lineId', { type: () => BigIntScalar }) lineId: bigint,
    @CurrentUser() user: AuthUser,
    @Context() ctx?: GraphQLRequestContext,
  ): Promise<boolean> {
    return this.promotions.removePromotionLine(lineId, auditActor(user, ctx));
  }
}
