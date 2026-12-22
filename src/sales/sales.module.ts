import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { PrismaQuotesRepository } from './prisma-quotes.repository.js';
import { QUOTES_REPOSITORY } from './quotes.repository.js';
import { QuotesResolver } from './quotes.resolver.js';
import { QuotesService } from './quotes.service.js';

/** Sales. GC-04: quotations; orders (GC-05) and sales with payments (GC-03) come next. */
@Module({
  imports: [PricingModule, SystemParametersModule],
  providers: [
    QuotesService,
    QuotesResolver,
    { provide: QUOTES_REPOSITORY, useClass: PrismaQuotesRepository },
  ],
  exports: [QuotesService],
})
export class SalesModule {}
