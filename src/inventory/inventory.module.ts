import { Module } from '@nestjs/common';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { COUNT_NOTIFIER, LogCountNotifier } from './count-notifier.js';
import { COUNTING_REPOSITORY } from './counting.repository.js';
import { CountingService } from './counting.service.js';
import { INVENTORY_REPOSITORY } from './inventory.repository.js';
import { InventoryResolver } from './inventory.resolver.js';
import { InventoryService } from './inventory.service.js';
import { PrismaCountingRepository } from './prisma-counting.repository.js';
import { PrismaInventoryRepository } from './prisma-inventory.repository.js';
import { ReceivingService } from './receiving.service.js';

/** Stock: InventoryService is the only place that moves it. Receipts (SE-07); counts and adjustments (SE-08). */
@Module({
  imports: [SystemParametersModule],
  providers: [
    InventoryService,
    ReceivingService,
    CountingService,
    InventoryResolver,
    { provide: INVENTORY_REPOSITORY, useClass: PrismaInventoryRepository },
    { provide: COUNTING_REPOSITORY, useClass: PrismaCountingRepository },
    { provide: COUNT_NOTIFIER, useClass: LogCountNotifier },
  ],
  exports: [InventoryService, ReceivingService, CountingService],
})
export class InventoryModule {}
