import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { Batcher } from '../common/batcher.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type Payment } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { RateService } from '../pricing/rate.service.js';
import {
  PAYMENTS_REPOSITORY,
  type PaymentsRepository,
} from './payments.repository.js';
import {
  applyToBalance,
  canVerify,
  computeExtractionDiscrepancies,
  isReportable,
  parseRejectionReason,
  parseUuid,
  usdEquivalent,
} from './payments.rules.js';
import type { RejectPaymentInput, VerifyPaymentInput } from './payments.types.js';

/**
 * Payment verification, balance application, and rejection (AF-03).
 * Only a VERIFIED payment reduces `Sale.balanceDueUsd` and `Partner.currentBalanceUsd`.
 */
@Injectable()
export class PaymentVerificationService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  constructor(
    @Inject(PAYMENTS_REPOSITORY) private readonly repo: PaymentsRepository,
    private readonly rates: RateService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /** Queue of REPORTED payments waiting for finance verification (RT-02). */
  pendingPayments(
    skip?: number | null,
    take?: number | null,
  ): Promise<Payment[]> {
    const p = page(skip, take);
    return this.repo.listPayments({ status: 'REPORTED' }, p.skip, p.take);
  }

  /**
   * Whether another non-rejected payment of the same method carries this payment's reference: a
   * warning for whoever verifies it, never an automatic rejection (AF-02 RF-05).
   */
  async duplicateReference(payment: Payment): Promise<boolean> {
    if (!payment.referenceNumber) return false;
    return this.duplicates.load(payment.id);
  }

  /** Batches duplicateReference over a whole list (pendingPayments, payments) into one query. */
  private readonly duplicates = new Batcher<bigint, boolean>(
    async (ids) => {
      const found = await this.repo.paymentsWithDuplicateReference(ids);
      return new Map(ids.map((id) => [id, found.has(id)]));
    },
    false,
  );

  /**
   * Fields whose final value differs from what the AI read on the receipt (AF-04 RF-05):
   * amountOriginal, paymentDate and/or referenceNumber. Empty without a readable extraction.
   */
  aiDiscrepancies(payment: Payment): string[] {
    return computeExtractionDiscrepancies(payment.aiExtraction, payment);
  }

  /**
   * Verifies a REPORTED payment and applies it to its credit order in one transaction (RF-01..RF-07):
   * - Conditional UPDATE WHERE status = 'REPORTED' prevents double verification under concurrency.
   * - Locks Sale and Partner rows (FOR UPDATE) so concurrent payments never produce negative balances.
   * - For VES payments, recalculates USD equivalent with RateService.at(paymentDate) (fails if missing).
   * - Enforces separation of duties: reportedBy cannot verify their own payment (RF-07).
   */
  async verifyPayment(
    input: VerifyPaymentInput,
    actor: AuditActor,
  ): Promise<Payment> {
    const paymentPublicId = parseUuid(input.paymentPublicId, 'paymentPublicId');
    const explicitSalePublicId =
      input.salePublicId !== undefined &&
      input.salePublicId !== null &&
      input.salePublicId !== ''
        ? parseUuid(input.salePublicId, 'salePublicId')
        : null;

    return this.transactions.run(async (tx) => {
      const found = await this.repo.findPaymentForVerification(
        paymentPublicId,
        tx,
      );
      if (!found) throw notFoundError();

      const { payment, inBaseCurrency, existingPartial } = found;
      const eligibility = canVerify(payment, actor.userId);
      if (!eligibility.ok) {
        if (eligibility.reason === 'SAME_USER') {
          throw conflictError('paymentPublicId', t('errors.payments.sameUser'));
        }
        throw conflictError(
          'paymentPublicId',
          t('errors.payments.alreadyProcessed'),
        );
      }

      // The order is the one the customer indicated when reporting (its PaymentPartial). A different
      // salePublicId is refused; it is only needed for a payment that has no order linked yet.
      let sale = null;
      if (explicitSalePublicId) {
        sale = await this.repo.findSaleByPublicId(explicitSalePublicId, tx);
        if (!sale) throw notFoundError();
        if (existingPartial && existingPartial.saleId !== sale.id) {
          throw conflictError(
            'salePublicId',
            t('errors.payments.saleMismatch'),
          );
        }
      } else if (existingPartial) {
        sale = await this.repo.findSaleById(existingPartial.saleId, tx);
        if (!sale) throw notFoundError();
      } else {
        throw validationError('salePublicId', 'REQUIRED');
      }

      if (sale.customerId !== payment.partnerId) {
        throw conflictError('salePublicId', t('errors.payments.saleNotPayable'));
      }

      // Lock Sale and Partner in deterministic order to serialize concurrent verifications (RT-04)
      await this.repo.lockSale(tx, sale.id);
      await this.repo.lockPartner(tx, payment.partnerId);

      const lockedSale = (await this.repo.findSaleById(sale.id, tx))!;
      if (lockedSale.isCreditSale && !isReportable(lockedSale)) {
        throw conflictError('salePublicId', t('errors.payments.saleNotPayable'));
      }
      if (!lockedSale.isCreditSale && lockedSale.status !== 'CONFIRMED') {
        throw conflictError('salePublicId', t('errors.payments.saleNotPayable'));
      }

      // RF-02: VES uses RateService.at(paymentDate); USD uses rate 1 without consulting RateService
      let rateId = payment.rateId;
      let exchangeRateVes = '1.000000';
      let amountUsd: Prisma.Decimal;

      if (inBaseCurrency) {
        amountUsd = usdEquivalent(payment.amountOriginal, true, '1');
      } else {
        const rate = await this.rates.at(payment.paymentDate);
        if (!rate) {
          throw conflictError('paymentDate', t('errors.payments.rateMissing'));
        }
        rateId = rate.id;
        exchangeRateVes = new Prisma.Decimal(rate.rateValue.toString()).toFixed(
          6,
        );
        amountUsd = usdEquivalent(
          payment.amountOriginal,
          false,
          rate.rateValue.toString(),
        );
      }

      // What the order still owes: the credit balance, or for a paid order its total minus the
      // other verified payments. A payment above it is refused (nothing is recorded): there is no
      // credit balance in favour of the customer to keep the excess (RF-03, confirm with business).
      const saleBalanceBefore = new Prisma.Decimal(lockedSale.balanceDueUsd);
      const owed = lockedSale.isCreditSale
        ? saleBalanceBefore
        : Prisma.Decimal.max(
            new Prisma.Decimal(lockedSale.totalUsd).minus(
              await this.repo.verifiedAppliedUsd(tx, lockedSale.id, payment.id),
            ),
            new Prisma.Decimal(0),
          );
      const application = applyToBalance(owed, amountUsd);
      if (application.excessUsd.gt(0)) {
        throw conflictError(
          'paymentPublicId',
          t('errors.payments.amountExceedsBalance'),
        );
      }

      const verifiedAt = this.now();
      const updated = await this.repo.markVerifiedConditional(tx, payment.id, {
        verifiedBy: actor.userId,
        verifiedAt,
        rateId,
        exchangeRateVes,
        amountUsdEquivalent: amountUsd.toFixed(2),
      });
      if (!updated) {
        throw conflictError(
          'paymentPublicId',
          t('errors.payments.alreadyProcessed'),
        );
      }

      const partnerBalanceBefore = await this.repo.findPartnerBalance(
        payment.partnerId,
        tx,
      );

      await this.repo.upsertPaymentPartial(tx, {
        existingPartialId: existingPartial?.id ?? null,
        paymentId: payment.id,
        saleId: lockedSale.id,
        amountAppliedUsd: application.appliedUsd.toFixed(2),
      });

      const newPartnerBalanceUsd = lockedSale.isCreditSale
        ? Prisma.Decimal.max(
            partnerBalanceBefore.minus(application.appliedUsd),
            new Prisma.Decimal(0),
          )
        : partnerBalanceBefore;

      if (lockedSale.isCreditSale) {
        await this.repo.updateBalancesOnVerify(tx, {
          saleId: lockedSale.id,
          newSaleBalanceUsd: application.newSaleBalanceUsd.toFixed(2),
          partnerId: payment.partnerId,
          newPartnerBalanceUsd: newPartnerBalanceUsd.toFixed(2),
        });
      }

      const aiDiscrepancies = computeExtractionDiscrepancies(
        payment.aiExtraction,
        payment,
      );

      await this.audit.record(
        actor,
        {
          action: 'APPROVE',
          entityName: 'Payment',
          entityPublicId: payment.publicId,
          oldValues: {
            status: payment.status,
            saleBalanceDueUsd: saleBalanceBefore.toFixed(2),
            partnerBalanceUsd: partnerBalanceBefore.toFixed(2),
          },
          newValues: {
            status: 'VERIFIED',
            salePublicId: lockedSale.publicId,
            exchangeRateVes,
            amountUsdEquivalent: amountUsd.toFixed(2),
            amountAppliedUsd: application.appliedUsd.toFixed(2),
            saleBalanceDueUsd: lockedSale.isCreditSale
              ? application.newSaleBalanceUsd.toFixed(2)
              : saleBalanceBefore.toFixed(2),
            partnerBalanceUsd: newPartnerBalanceUsd.toFixed(2),
            ...(aiDiscrepancies.length > 0 ? { aiDiscrepancies } : {}),
          },
          reason: input.reason?.trim() || 'PAYMENT_VERIFIED',
        },
        tx,
      );

      return (await this.repo.findPaymentByPublicId(payment.publicId, tx))!;
    });
  }

  /**
   * Rejects a REPORTED payment with a mandatory reason; balances remain unchanged (RF-05).
   */
  async rejectPayment(
    input: RejectPaymentInput,
    actor: AuditActor,
  ): Promise<Payment> {
    const paymentPublicId = parseUuid(input.paymentPublicId, 'paymentPublicId');
    const reason = parseRejectionReason(input.reason);

    return this.transactions.run(async (tx) => {
      const payment = await this.repo.findPaymentByPublicId(
        paymentPublicId,
        tx,
      );
      if (!payment) throw notFoundError();
      if (payment.status !== 'REPORTED') {
        throw conflictError(
          'paymentPublicId',
          t('errors.payments.alreadyProcessed'),
        );
      }

      const updatedAt = this.now();
      const updated = await this.repo.markRejectedConditional(tx, payment.id, {
        rejectionReason: reason,
        updatedAt,
      });
      if (!updated) {
        throw conflictError(
          'paymentPublicId',
          t('errors.payments.alreadyProcessed'),
        );
      }

      await this.audit.record(
        actor,
        {
          action: 'REJECT',
          entityName: 'Payment',
          entityPublicId: payment.publicId,
          oldValues: { status: payment.status },
          newValues: { status: 'REJECTED', rejectionReason: reason },
          reason,
        },
        tx,
      );

      return (await this.repo.findPaymentByPublicId(payment.publicId, tx))!;
    });
  }
}
