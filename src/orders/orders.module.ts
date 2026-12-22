import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { ORDERS_REPOSITORY } from './orders.repository.js';
import { OrdersResolver } from './orders.resolver.js';
import { OrdersService } from './orders.service.js';
import { PrismaOrdersRepository } from './prisma-orders.repository.js';
import { ReservationsScheduler } from './reservations.scheduler.js';
import { ReservationsService } from './reservations.service.js';

/** Online orders, stock reservations and reported payments (GC-05). */
@Module({
  imports: [
    InventoryModule,
    PricingModule,
    SalesModule,
    SystemParametersModule,
  ],
  providers: [
    OrdersService,
    ReservationsService,
    ReservationsScheduler,
    OrdersResolver,
    { provide: ORDERS_REPOSITORY, useClass: PrismaOrdersRepository },
  ],
  exports: [OrdersService, ReservationsService],
})
export class OrdersModule {}
