import { Inject, Injectable, Logger } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type Payment } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { RateService } from '../pricing/rate.service.js';
import {
  PAYMENT_NOTIFIER,
  type PaymentNotifier,
} from './payment-notifier.js';
import {
  PAYMENTS_REPOSITORY,
  type PaymentsRepository,
} from './payments.repository.js';
import {
  isOverdue,
  isReportable,
  parseOptionalReceiptUrl,
  parsePaymentAmount,
  parsePaymentDate,
  parsePaymentDescription,
  parsePaymentReference,
  parseUuid,
  requiresReference,
  usdEquivalent,
} from './payments.rules.js';
import type {
  CreditOrder,
  PaymentsFilterInput,
  ReportCreditPaymentInput,
} from './payments.types.js';

export interface PaymentCaller {
  actor: AuditActor;
  partnerId: bigint | null;
}

/**
 * Customer credit account view and reported payments (AF-02).
 * Reporting a payment creates a REPORTED row without creating PaymentPartial or reducing
 * Sale.balanceDueUsd / Partner.currentBalanceUsd (only AF-03 verification reduces balances).
 */
@Injectable()
export class PaymentsService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @Inject(PAYMENTS_REPOSITORY) private readonly repo: PaymentsRepository,
    private readonly rates: RateService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Inject(PAYMENT_NOTIFIER) private readonly notifier: PaymentNotifier,
  ) {}

  /** Returns paginated confirmed credit orders of the authenticated customer (RF-01). */
  async myCreditAccount(
    caller: PaymentCaller,
    skip?: number | null,
    take?: number | null,
  ): Promise<CreditOrder[]> {
    if (caller.partnerId == null) return [];
    const p = page(skip, take);
    const sales = await this.repo.listCreditOrders(
      caller.partnerId,
      p.skip,
      p.take,
    );
    const now = this.now();

    return sales.map((s) => {
      const total = new Prisma.Decimal(s.totalUsd);
      const balance = new Prisma.Decimal(s.balanceDueUsd);
      const verifiedPaid = Prisma.Decimal.max(
        total.minus(balance),
        new Prisma.Decimal(0),
      );
      return {
        publicId: s.publicId,
        orderNumber: s.orderNumber,
        totalUsd: total.toFixed(2),
        verifiedPaidUsd: verifiedPaid.toFixed(2),
        balanceDueUsd: balance.toFixed(2),
        dueDate: s.dueDate,
        isOverdue: isOverdue(s.dueDate, balance, now),
        confirmedAt: s.confirmedAt,
      };
    });
  }

  /**
   * Reports a customer payment against one of their own confirmed credit orders (RF-02..RF-05).
   * Idempotent by client `publicId` (UUIDv7); leaves balances untouched until verified by AF-03.
   */
  async reportCreditPayment(
    input: ReportCreditPaymentInput,
    caller: PaymentCaller,
  ): Promise<Payment> {
    if (caller.partnerId == null) {
      throw new GraphQLError(t('errors.sales.noPartner'), {
        extensions: { code: 'FAILED_PRECONDITION' },
      });
    }

    const publicId = parseUuid(input.publicId, 'publicId');
    const salePublicId = parseUuid(input.salePublicId, 'salePublicId');
    const methodCode =
      typeof input.paymentMethodCode === 'string'
        ? input.paymentMethodCode.trim().toUpperCase()
        : '';
    if (!methodCode) throw validationError('paymentMethodCode', 'REQUIRED');

    const method = await this.repo.findPaymentMethodByCode(methodCode);
    if (!method || !method.isActive) {
      throw validationError('paymentMethodCode', 'INVALID');
    }

    const amountOriginal = parsePaymentAmount(input.amountOriginal);
    const referenceNumber = parsePaymentReference(
      input.referenceNumber,
      requiresReference(method),
    );
    const description = parsePaymentDescription(input.description);
    const paymentDate = parsePaymentDate(input.paymentDate, this.now());
    const receiptImageUrl = parseOptionalReceiptUrl(input.receiptImageUrl);

    const sale = await this.repo.findSaleByPublicId(salePublicId);
    if (!sale) throw notFoundError();
    if (sale.customerId !== caller.partnerId) {
      throw new GraphQLError(t('errors.auth.forbidden'), {
        extensions: { code: 'FORBIDDEN' },
      });
    }
    if (!isReportable(sale)) {
      throw conflictError('salePublicId', t('errors.payments.saleNotPayable'));
    }

    const rate = await this.rates.at(paymentDate);
    if (!rate) {
      throw new GraphQLError(t('errors.sales.noRate'), {
        extensions: { code: 'SERVICE_UNAVAILABLE' },
      });
    }
    const rateValue = new Prisma.Decimal(rate.rateValue.toString());
    const amountUsd = usdEquivalent(
      amountOriginal,
      method.inBaseCurrency,
      rateValue,
    );

    if (amountUsd.gt(sale.balanceDueUsd)) {
      throw conflictError(
        'amountOriginal',
        t('errors.payments.amountExceedsBalance'),
      );
    }

    let createdNew = false;
    let duplicateRefWarning = false;

    const payment = await this.transactions.run((tx) =>
      idempotent(publicId, {
        find: () => this.repo.findPaymentByPublicId(publicId, tx),
        same: (existing) =>
          existing.partnerId === caller.partnerId &&
          existing.paymentMethodId === method.id &&
          new Prisma.Decimal(existing.amountOriginal.toString()).equals(
            amountOriginal,
          ) &&
          (existing.referenceNumber ?? null) === referenceNumber &&
          (existing.description ?? null) === description,
        create: async () => {
          createdNew = true;
          duplicateRefWarning = referenceNumber
            ? await this.repo.hasDuplicateReference(
                method.id,
                referenceNumber,
                tx,
              )
            : false;

          const created = await this.repo.createReportedPayment(tx, {
            publicId,
            partnerId: sale.customerId,
            paymentMethodId: method.id,
            currencyId: method.currencyId,
            rateId: rate.id,
            exchangeRateVes: rateValue.toFixed(6),
            amountOriginal: amountOriginal.toFixed(2),
            amountUsdEquivalent: amountUsd.toFixed(2),
            referenceNumber,
            description,
            receiptImageUrl,
            paymentDate,
            reportedBy: caller.actor.userId,
          });

          await this.audit.record(
            caller.actor,
            {
              action: 'CREATE',
              entityName: 'Payment',
              entityPublicId: created.publicId,
              newValues: {
                salePublicId: sale.publicId,
                paymentMethodCode: method.code,
                status: created.status,
                amountOriginal: amountOriginal.toFixed(2),
                amountUsdEquivalent: amountUsd.toFixed(2),
                exchangeRateVes: rateValue.toFixed(6),
                referenceNumber,
                description,
                duplicateReferenceWarning: duplicateRefWarning,
              },
            },
            tx,
          );

          return created;
        },
      }),
    );

    if (createdNew) {
      try {
        await this.notifier.paymentReported({
          paymentPublicId: payment.publicId,
          salePublicId: sale.publicId,
          amountUsdEquivalent: amountUsd.toFixed(2),
          duplicateReferenceWarning: duplicateRefWarning,
        });
      } catch (err) {
        this.logger.warn(
          `Payment notification failed for ${payment.publicId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return payment;
  }

  /** Returns the authenticated customer's own payments, newest first (RF-06). */
  myPayments(
    caller: PaymentCaller,
    skip?: number | null,
    take?: number | null,
  ): Promise<Payment[]> {
    if (caller.partnerId == null) return Promise.resolve([]);
    const p = page(skip, take);
    return this.repo.listPayments(
      { partnerId: caller.partnerId },
      p.skip,
      p.take,
    );
  }

  /** Staff listing of payments (requires payments.payment.read). */
  listPayments(
    filter: PaymentsFilterInput | null | undefined,
    skip?: number | null,
    take?: number | null,
  ): Promise<Payment[]> {
    const p = page(skip, take);
    return this.repo.listPayments(
      {
        status: filter?.status ?? null,
        partnerId: filter?.partnerId ?? null,
      },
      p.skip,
      p.take,
    );
  }
}
