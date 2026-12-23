import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { RbacModule } from '../rbac/rbac.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { InventoryCountSyncHandler } from './handlers/inventory-count.sync-handler.js';
import { QuickOrderSyncHandler } from './handlers/quick-order.sync-handler.js';
import { ReceiptSyncHandler } from './handlers/receipt.sync-handler.js';
import { SYNC_HANDLERS } from './handlers/sync-handler.interface.js';
import { PrismaSyncRepository } from './prisma-sync.repository.js';
import { SYNC_REPOSITORY } from './sync.repository.js';
import { SyncResolver } from './sync.resolver.js';
import { SyncService } from './sync.service.js';

@Module({
  imports: [InventoryModule, RbacModule, SystemParametersModule],
  providers: [
    SyncService,
    SyncResolver,
    ReceiptSyncHandler,
    InventoryCountSyncHandler,
    QuickOrderSyncHandler,
    { provide: SYNC_REPOSITORY, useClass: PrismaSyncRepository },
    // QUICK_ORDER is validated and checked for conflicts, but stays PENDING until the GC quick
    // order exists; INVENTORY_COUNT is recorded through SE-08 (see docs/sincronizacion-offline.md).
    {
      provide: SYNC_HANDLERS,
      inject: [
        ReceiptSyncHandler,
        InventoryCountSyncHandler,
        QuickOrderSyncHandler,
      ],
      useFactory: (
        receipt: ReceiptSyncHandler,
        inventoryCount: InventoryCountSyncHandler,
        quickOrder: QuickOrderSyncHandler,
      ) => [receipt, inventoryCount, quickOrder],
    },
  ],
  exports: [SyncService],
})
export class SyncModule {}
