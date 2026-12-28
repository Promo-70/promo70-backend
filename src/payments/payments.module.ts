import { Module } from '@nestjs/common';
import { PricingModule } from '../pricing/pricing.module.js';
import { RbacModule } from '../rbac/rbac.module.js';
import {
  NotificationPaymentNotifier,
  PAYMENT_NOTIFIER,
} from './payment-notifier.js';
import { PaymentVerificationService } from './payment-verification.service.js';
import { PAYMENTS_REPOSITORY } from './payments.repository.js';
import { PaymentsResolver } from './payments.resolver.js';
import { PaymentsService } from './payments.service.js';
import { PrismaPaymentsRepository } from './prisma-payments.repository.js';
import {
  NullReceiptExtractionGateway,
  RECEIPT_EXTRACTION_GATEWAY,
} from './receipt-extraction.gateway.js';
import { ReceiptExtractionService } from './receipt-extraction.service.js';

@Module({
  imports: [PricingModule, RbacModule],
  providers: [
    PaymentsService,
    PaymentVerificationService,
    ReceiptExtractionService,
    PaymentsResolver,
    { provide: PAYMENTS_REPOSITORY, useClass: PrismaPaymentsRepository },
    { provide: PAYMENT_NOTIFIER, useClass: NotificationPaymentNotifier },
    {
      provide: RECEIPT_EXTRACTION_GATEWAY,
      useClass: NullReceiptExtractionGateway,
    },
  ],
  exports: [PaymentsService, PaymentVerificationService, ReceiptExtractionService],
})
export class PaymentsModule {}
