import { Module } from '@nestjs/common';
import { RbacModule } from '../rbac/rbac.module.js';
import { SystemParametersModule } from '../system-parameters/system-parameters.module.js';
import {
  CASH_CLOSING_NOTIFIER,
  LogCashClosingNotifier,
} from './cash-closing-notifier.js';
import { CASH_CLOSING_REPOSITORY } from './cash-closing.repository.js';
import { CashClosingResolver } from './cash-closing.resolver.js';
import { CashClosingService } from './cash-closing.service.js';
import { PrismaCashClosingRepository } from './prisma-cash-closing.repository.js';

@Module({
  imports: [RbacModule, SystemParametersModule],
  providers: [
    CashClosingService,
    CashClosingResolver,
    { provide: CASH_CLOSING_REPOSITORY, useClass: PrismaCashClosingRepository },
    { provide: CASH_CLOSING_NOTIFIER, useClass: LogCashClosingNotifier },
  ],
  exports: [CashClosingService],
})
export class CashClosingModule {}
