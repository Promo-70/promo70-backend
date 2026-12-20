import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import { PurchaseApprovalResolver } from './purchase-approval.resolver.js';
import { PurchaseApprovalService } from './purchase-approval.service.js';
import { LogPurchaseNotifier, PURCHASE_NOTIFIER } from './purchase-notifier.js';
import { PrismaPurchasingRepository } from './prisma-purchasing.repository.js';
import { PURCHASING_REPOSITORY } from './purchasing.repository.js';
import { PurchasingResolver } from './purchasing.resolver.js';
import { PurchasingService } from './purchasing.service.js';

/** Reposition suggestions, suppliers and purchase orders (SE-05), and their approval (SE-06). Receipt: SE-07. */
@Module({
  imports: [PricingModule, SystemParametersModule],
  providers: [
    PurchasingService,
    PurchasingResolver,
    PurchaseApprovalService,
    PurchaseApprovalResolver,
    { provide: PURCHASING_REPOSITORY, useClass: PrismaPurchasingRepository },
    { provide: PURCHASE_NOTIFIER, useClass: LogPurchaseNotifier },
  ],
  exports: [PurchasingService],
})
export class PurchasingModule {}
