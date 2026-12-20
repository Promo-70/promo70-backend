import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import { LogPurchaseNotifier, PURCHASE_NOTIFIER } from './purchase-notifier.js';
import { PrismaPurchasingRepository } from './prisma-purchasing.repository.js';
import { PURCHASING_REPOSITORY } from './purchasing.repository.js';
import { PurchasingResolver } from './purchasing.resolver.js';
import { PurchasingService } from './purchasing.service.js';

/** Reposition suggestions, suppliers and purchase orders (SE-05). Approval: SE-06. Receipt: SE-07. */
@Module({
  imports: [PricingModule],
  providers: [
    PurchasingService,
    PurchasingResolver,
    { provide: PURCHASING_REPOSITORY, useClass: PrismaPurchasingRepository },
    { provide: PURCHASE_NOTIFIER, useClass: LogPurchaseNotifier },
  ],
  exports: [PurchasingService],
})
export class PurchasingModule {}
