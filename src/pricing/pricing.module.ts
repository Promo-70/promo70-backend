import { Module } from '@nestjs/common';
import { BcvRateScheduler } from './bcv-rate.scheduler.js';
import { BcvRateSource, RATE_SOURCE } from './bcv-rate.source.js';
import { OfficialRateResolver } from './rate.resolver.js';
import { RateService } from './rate.service.js';

/** Official USD to VES rate (GC-01): registered by hand or brought from the BCV every hour. */
@Module({
  providers: [
    RateService,
    OfficialRateResolver,
    BcvRateScheduler,
    { provide: RATE_SOURCE, useClass: BcvRateSource },
  ],
  exports: [RateService],
})
export class PricingModule {}
