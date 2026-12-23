import { Module } from '@nestjs/common';
import { RbacModule } from '../rbac/rbac.module.js';
import { AFTER_SALES_REPOSITORY } from './after-sales.repository.js';
import { AfterSalesResolver } from './after-sales.resolver.js';
import { AfterSalesService } from './after-sales.service.js';
import { PrismaAfterSalesRepository } from './prisma-after-sales.repository.js';

@Module({
  imports: [RbacModule],
  providers: [
    AfterSalesService,
    AfterSalesResolver,
    { provide: AFTER_SALES_REPOSITORY, useClass: PrismaAfterSalesRepository },
  ],
  exports: [AfterSalesService],
})
export class AfterSalesModule {}
