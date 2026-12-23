import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import {
  LogPaymentNotifier,
  PAYMENT_NOTIFIER,
} from './payment-notifier.js';
import { PaymentVerificationService } from './payment-verification.service.js';
import { PAYMENTS_REPOSITORY } from './payments.repository.js';
import { PaymentsResolver } from './payments.resolver.js';
import { PaymentsService } from './payments.service.js';
import { PrismaPaymentsRepository } from './prisma-payments.repository.js';

@Module({
  imports: [PricingModule],
  providers: [
    PaymentsService,
    PaymentVerificationService,
    PaymentsResolver,
    { provide: PAYMENTS_REPOSITORY, useClass: PrismaPaymentsRepository },
    { provide: PAYMENT_NOTIFIER, useClass: LogPaymentNotifier },
  ],
  exports: [PaymentsService, PaymentVerificationService],
})
export class PaymentsModule {}
