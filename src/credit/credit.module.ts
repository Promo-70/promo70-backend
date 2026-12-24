import { Module } from '@nestjs/common';
import { CREDIT_REPOSITORY } from './credit.repository.js';
import { CreditResolver } from './credit.resolver.js';
import { CreditService } from './credit.service.js';
import { PrismaCreditRepository } from './prisma-credit.repository.js';

@Module({
  providers: [
    CreditService,
    CreditResolver,
    { provide: CREDIT_REPOSITORY, useClass: PrismaCreditRepository },
  ],
  exports: [CreditService],
})
export class CreditModule {}
