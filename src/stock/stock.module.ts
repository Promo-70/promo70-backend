import { Module } from '@nestjs/common';
import { PrismaStockRepository } from './prisma-stock.repository.js';
import { STOCK_REPOSITORY } from './stock.repository.js';
import { StockResolver } from './stock.resolver.js';
import { StockService } from './stock.service.js';

@Module({
  providers: [StockService, StockResolver, { provide: STOCK_REPOSITORY, useClass: PrismaStockRepository }],
})
export class StockModule {}
