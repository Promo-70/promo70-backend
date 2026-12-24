import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { RbacModule } from '../rbac/rbac.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { AFTER_SALES_REPOSITORY } from './after-sales.repository.js';
import { AfterSalesResolver } from './after-sales.resolver.js';
import { AfterSalesService } from './after-sales.service.js';
import { ClaimEvaluationService } from './claim-evaluation.service.js';
import { PrismaAfterSalesRepository } from './prisma-after-sales.repository.js';

@Module({
  imports: [RbacModule, InventoryModule, SalesModule],
  providers: [
    AfterSalesService,
    ClaimEvaluationService,
    AfterSalesResolver,
    { provide: AFTER_SALES_REPOSITORY, useClass: PrismaAfterSalesRepository },
  ],
  exports: [AfterSalesService, ClaimEvaluationService],
})
export class AfterSalesModule {}
