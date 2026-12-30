import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import {
  PriceListFieldsResolver,
  PriceListResolver,
} from './price-list.resolver.js';
import { PriceListService } from './price-list.service.js';

/** Price lists in USD and their rules by product or category. */
@Module({
  imports: [PricingModule],
  providers: [PriceListResolver, PriceListFieldsResolver, PriceListService],
})
export class PriceListsModule {}
