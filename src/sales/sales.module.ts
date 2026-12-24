import { Module } from '@nestjs/common';
import { CreditModule } from '../credit/credit.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { CANCEL_SALE_REPOSITORY } from './cancel-sale.repository.js';
import { CancelSaleService } from './cancel-sale.service.js';
import { COUNTER_ORDERS_REPOSITORY } from './counter-orders.repository.js';
import { CounterOrdersResolver } from './counter-orders.resolver.js';
import { CounterOrdersService } from './counter-orders.service.js';
import { PrismaCancelSaleRepository } from './prisma-cancel-sale.repository.js';
import { PrismaCounterOrdersRepository } from './prisma-counter-orders.repository.js';
import { PrismaQuotesRepository } from './prisma-quotes.repository.js';
import { QUOTES_REPOSITORY } from './quotes.repository.js';
import { QuotesResolver } from './quotes.resolver.js';
import { QuotesService } from './quotes.service.js';
import { SalesResolver } from './sales.resolver.js';

/** Sales: quotations (GC-04) and counter sales with several payments (GC-03) and
 * annulment of confirmed sales (GC-10). Online orders live in src/orders. */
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
    CancelSaleService,
    SalesResolver,
    { provide: CANCEL_SALE_REPOSITORY, useClass: PrismaCancelSaleRepository },
  ],
  exports: [QuotesService, CancelSaleService],
})
export class SalesModule {}
