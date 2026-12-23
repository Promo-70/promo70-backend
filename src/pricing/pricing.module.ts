import { Module } from '@nestjs/common';
import { BcvRateScheduler } from './bcv-rate.scheduler.js';
import { BcvRateSource, RATE_SOURCE } from './bcv-rate.source.js';
import { PricingResolver } from './pricing.resolver.js';
import { PRICING_REPOSITORY } from './pricing.repository.js';
import { PricingService } from './pricing.service.js';
import { PrismaPricingRepository } from './prisma-pricing.repository.js';
import { OfficialRateResolver } from './rate.resolver.js';
import { ProductVesResolver } from './product-ves.resolver.js';
import { RateService } from './rate.service.js';

/**
 * Official USD to VES rate (GC-01): registered by hand or brought from the BCV every hour.
 * Price of a part in both currencies with the customer's price list (GC-02).
 */
@Module({
  providers: [
    RateService,
    PricingService,
    PricingResolver,
    { provide: PRICING_REPOSITORY, useClass: PrismaPricingRepository },
    OfficialRateResolver,
    BcvRateScheduler,
    ProductVesResolver,
    { provide: RATE_SOURCE, useClass: BcvRateSource },
  ],
  exports: [RateService, PricingService],
})
export class PricingModule {}
