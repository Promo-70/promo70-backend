import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { ContactConsentService } from './contact-consent.service.js';
import { PromotionResolver } from './promotion.resolver.js';
import { PromotionService } from './promotion.service.js';

/** Web promotions, business contact details, and customer marketing consent (SC-03). */
@Module({
  imports: [PricingModule, SystemParametersModule],
  providers: [PromotionService, ContactConsentService, PromotionResolver],
  exports: [PromotionService, ContactConsentService],
})
export class PromotionsModule {}
