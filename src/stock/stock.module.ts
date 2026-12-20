import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import { PrismaStockRepository } from './prisma-stock.repository.js';
import { STOCK_REPOSITORY } from './stock.repository.js';
import { StockResolver } from './stock.resolver.js';
import { StockService } from './stock.service.js';

@Module({
  imports: [PricingModule],
  providers: [
    StockService,
    StockResolver,
    { provide: STOCK_REPOSITORY, useClass: PrismaStockRepository },
  ],
  exports: [StockService],
})
export class StockModule {}
