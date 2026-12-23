import { Module } from '@nestjs/common';
import { INVENTORY_REPOSITORY } from './inventory.repository.js';
import { InventoryResolver } from './inventory.resolver.js';
import { InventoryService } from './inventory.service.js';
import { PrismaInventoryRepository } from './prisma-inventory.repository.js';
import { ReceivingService } from './receiving.service.js';

/** Stock: InventoryService is the only place that moves it. Receipts (SE-07); counts are SE-08. */
@Module({
  providers: [
    InventoryService,
    ReceivingService,
    InventoryResolver,
    { provide: INVENTORY_REPOSITORY, useClass: PrismaInventoryRepository },
  ],
  exports: [InventoryService, ReceivingService],
})
export class InventoryModule {}
