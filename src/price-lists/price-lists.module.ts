import { Module } from '@nestjs/common';
import { PriceListResolver } from './price-list.resolver.js';
import { PriceListService } from './price-list.service.js';

/** Price lists in USD and their rules by product or category. */
@Module({
  providers: [PriceListResolver, PriceListService],
})
export class PriceListsModule {}
