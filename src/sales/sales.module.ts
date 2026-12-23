import { Module } from '@nestjs/common';
import { CreditModule } from '../credit/credit.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { COUNTER_ORDERS_REPOSITORY } from './counter-orders.repository.js';
import { CounterOrdersResolver } from './counter-orders.resolver.js';
import { CounterOrdersService } from './counter-orders.service.js';
import { PrismaCounterOrdersRepository } from './prisma-counter-orders.repository.js';
import { PrismaQuotesRepository } from './prisma-quotes.repository.js';
import { QUOTES_REPOSITORY } from './quotes.repository.js';
import { QuotesResolver } from './quotes.resolver.js';
import { QuotesService } from './quotes.service.js';

/** Sales: quotations (GC-04) and counter sales with several payments (GC-03). Online orders live in src/orders. */
@Module({
  imports: [CreditModule, InventoryModule, PricingModule, SystemParametersModule],
  providers: [
    QuotesService,
    QuotesResolver,
    { provide: QUOTES_REPOSITORY, useClass: PrismaQuotesRepository },
    CounterOrdersService,
    CounterOrdersResolver,
    {
      provide: COUNTER_ORDERS_REPOSITORY,
      useClass: PrismaCounterOrdersRepository,
    },
  ],
  exports: [QuotesService],
})
export class SalesModule {}
