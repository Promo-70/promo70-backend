import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { StockModule } from '../stock/stock.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { CancellationService } from './cancellation.service.js';
import { FulfillmentService } from './fulfillment.service.js';
import { OrderDraftService } from './order-draft.service.js';
import { ORDER_STATUS_REPOSITORY } from './order-status.repository.js';
import { OrderStatusService } from './order-status.service.js';
import { ORDERS_REPOSITORY } from './orders.repository.js';
import { OrdersResolver } from './orders.resolver.js';
import { OrdersService } from './orders.service.js';
import { PrismaOrderStatusRepository } from './prisma-order-status.repository.js';
import { PrismaOrdersRepository } from './prisma-orders.repository.js';
import { ReservationsScheduler } from './reservations.scheduler.js';
import { ReservationsService } from './reservations.service.js';

/**
 * Online orders, stock reservations and reported payments (GC-05), order building support (GC-06),
 * fulfillment (GC-07), the customer's order status (GC-08) and cancellation (GC-09).
 */
@Module({
  imports: [
    InventoryModule,
    PricingModule,
    SalesModule,
    StockModule,
    SystemParametersModule,
  ],
  providers: [
    OrdersService,
    ReservationsService,
    ReservationsScheduler,
    OrderDraftService,
    FulfillmentService,
    OrderStatusService,
    CancellationService,
    OrdersResolver,
    { provide: ORDER_STATUS_REPOSITORY, useClass: PrismaOrderStatusRepository },
    { provide: ORDERS_REPOSITORY, useClass: PrismaOrdersRepository },
  ],
  exports: [OrdersService, ReservationsService],
})
export class OrdersModule {}
