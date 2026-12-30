import { Module } from '@nestjs/common';
import { RbacModule } from '../rbac/rbac.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import {
  CASH_CLOSING_NOTIFIER,
  NotificationCashClosingNotifier,
} from './cash-closing-notifier.js';
import { CASH_CLOSING_REPOSITORY } from './cash-closing.repository.js';
import { CashClosingResolver } from './cash-closing.resolver.js';
import { CashClosingService } from './cash-closing.service.js';
import { PrismaCashClosingRepository } from './prisma-cash-closing.repository.js';
import { PrismaPosRepository } from './prisma-pos.repository.js';
import { POS_REPOSITORY } from './pos.repository.js';
import { PosResolver } from './pos.resolver.js';
import { PosService } from './pos.service.js';

@Module({
  imports: [RbacModule, SystemParametersModule],
  providers: [
    CashClosingService,
    CashClosingResolver,
    PosService,
    PosResolver,
    { provide: CASH_CLOSING_REPOSITORY, useClass: PrismaCashClosingRepository },
    { provide: POS_REPOSITORY, useClass: PrismaPosRepository },
    { provide: CASH_CLOSING_NOTIFIER, useClass: NotificationCashClosingNotifier },
  ],
  exports: [CashClosingService, PosService],
})
export class CashClosingModule {}
