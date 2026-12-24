import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type Partner } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { isCustomer } from '../partners/partners.rules.js';
import { CREDIT_REPOSITORY, type CreditRepository } from './credit.repository.js';
import {
  assertUuid,
  computeDueDate,
  creditLimitExceededError,
  type DecimalInput,
  exceedsLimit,
  maxDaysDue,
  parseCreditLimit,
  parseMandatoryReason,
} from './credit.rules.js';
import {
  CreditOverrideDecision,
  type CreditOverrideInput,
  type CustomerCreditStatus,
  type SetCustomerCreditInput,
} from './credit.types.js';

export interface CreditCheckOptions {
  actor: AuditActor;
  salePublicId?: string;
  asOf?: Date;
  canOverride?: boolean;
  override?: CreditOverrideInput | null;
}

export interface CreditApproval {
  paymentTermId: bigint;
  dueDate: Date;
  balanceDueUsd: string;
  creditOverrideBy: bigint | null;
  creditOverrideReason: string | null;
}

/**
 * Thrown inside a confirmation transaction when a reviewer chooses REJECT on an over-limit sale.
 * The confirmation transaction rolls back cleanly, and the caller persists the rejection audit
 * via `recordCreditRejection` before surfacing the `CREDIT_LIMIT_EXCEEDED` error to the client.
 */
export class CreditOverrideRejectedError extends Error {
  constructor(
    readonly auditTargetPublicId: string,
    readonly auditOldValues: object,
    readonly auditNewValues: object,
    readonly reason: string,
    readonly gqlError: GraphQLError,
  ) {
    super(gqlError.message);
  }
}

/**
 * Customer credit limit, payment terms, limit verification with row locking, and override
 * decisions (AF-01).
 */
@Injectable()
export class CreditService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  constructor(
    @Inject(CREDIT_REPOSITORY) private readonly repo: CreditRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /**
   * Assigns or updates a customer's `creditLimitUsd` and `paymentTermId` (AF-01 RF-01 / RF-05).
   * Locks the Partner row and records the change (old/new values + mandatory reason) in AuditLog
   * within the same transaction.
   */
  async setCustomerCredit(
    input: SetCustomerCreditInput,
    actor: AuditActor,
  ): Promise<Partner> {
    const partnerPublicId = assertUuid(input.partnerPublicId, 'partnerPublicId');
    const limit = parseCreditLimit(input.creditLimitUsd, 'creditLimitUsd');
    const reason = parseMandatoryReason(input.reason);
    const termPublicId =
      input.paymentTermPublicId === undefined
        ? undefined
        : input.paymentTermPublicId === null || input.paymentTermPublicId === ''
          ? null
          : assertUuid(input.paymentTermPublicId, 'paymentTermPublicId');

    return this.transactions.run(async (tx) => {
      const found = await this.repo.findPartnerByPublicId(partnerPublicId, tx);
      if (!found) throw notFoundError();

      await this.repo.lockPartner(tx, found.id);
      const partner = (await this.repo.findPartnerById(found.id, tx))!;

      if (!isCustomer(partner.partnerType)) {
        throw conflictError('partnerPublicId', t('errors.credit.notACustomer'));
      }

      let nextTermId = partner.paymentTermId;
      let nextTermPublicId = partner.paymentTerm?.publicId ?? null;

      if (termPublicId === null) {
        nextTermId = null;
        nextTermPublicId = null;
      } else if (termPublicId !== undefined) {
        const term = await this.repo.findPaymentTermByPublicId(termPublicId, tx);
        if (!term || !term.isActive || term.lines.length === 0) {
          throw validationError('paymentTermPublicId', 'INVALID');
        }
        nextTermId = term.id;
        nextTermPublicId = term.publicId;
      }

      const oldValues = {
        creditLimitUsd: partner.creditLimitUsd.toFixed(2),
        paymentTermId: partner.paymentTermId?.toString() ?? null,
        paymentTermPublicId: partner.paymentTerm?.publicId ?? null,
      };
      const newValues = {
        creditLimitUsd: limit.toFixed(2),
        paymentTermId: nextTermId?.toString() ?? null,
        paymentTermPublicId: nextTermPublicId,
      };

      const updated = await this.repo.updateCustomerCredit(tx, partner.id, {
        creditLimitUsd: limit.toFixed(2),
        paymentTermId: nextTermId,
      });

      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'Partner',
          entityPublicId: partner.publicId,
          oldValues,
          newValues,
          reason,
        },
        tx,
      );

      return updated;
    });
  }

  /** Returns the customer's credit limit, current open balance, available credit, and term (RT-02). */
  async creditStatus(partnerPublicId: string): Promise<CustomerCreditStatus> {
    const cleanId = assertUuid(partnerPublicId, 'partnerPublicId');
    const partner = await this.repo.findPartnerByPublicId(cleanId);
    if (!partner) throw notFoundError();
    if (!isCustomer(partner.partnerType)) {
      throw conflictError('partnerPublicId', t('errors.credit.notACustomer'));
    }

    const check = exceedsLimit(
      partner.currentBalanceUsd,
      0,
      partner.creditLimitUsd,
    );

    return {
      partnerPublicId: partner.publicId,
      creditLimitUsd: check.limitUsd.toFixed(2),
      currentBalanceUsd: check.balanceUsd.toFixed(2),
      availableCreditUsd: check.availableUsd.toFixed(2),
      paymentTerm: partner.paymentTerm
        ? {
            publicId: partner.paymentTerm.publicId,
            name: partner.paymentTerm.name,
            maxDaysDue: maxDaysDue(partner.paymentTerm.lines),
          }
        : null,
    };
  }

  /**
   * Verifies that a credit sale fits the customer's limit inside the caller's transaction (RT-01/RT-04).
   * `totalUsd` is the amount financed: the sale total minus what was already paid at the till.
   * - Acquires `SELECT ... FOR UPDATE` on Partner so concurrent confirmations serialize.
   * - Increments `Partner.currentBalanceUsd` (and extends `creditLimitUsd` on EXTEND) in the same tx.
   * - Throws `CREDIT_LIMIT_EXCEEDED` with `{ limitUsd, balanceUsd, excessUsd }` when over limit without override.
   * - Throws `CreditOverrideRejectedError` on REJECT so the caller rolls back the sale and commits the rejection audit.
   */
  async assertWithinLimit(
    customerId: bigint,
    totalUsd: DecimalInput,
    tx: Tx,
    options: CreditCheckOptions,
  ): Promise<CreditApproval> {
    const total = new Prisma.Decimal(totalUsd);
    if (!total.isFinite() || total.lte(0)) {
      throw validationError('totalUsd', 'INVALID');
    }

    await this.repo.lockPartner(tx, customerId);
    const partner = await this.repo.findPartnerById(customerId, tx);
    if (!partner) throw notFoundError();

    if (!isCustomer(partner.partnerType)) {
      throw conflictError('customerId', t('errors.credit.notACustomer'));
    }
    // A deactivated customer gets no new credit (AF-01 F13).
    if (!partner.isActive) {
      throw conflictError('customerId', t('errors.credit.inactiveCustomer'));
    }
    if (
      !partner.paymentTerm ||
      !partner.paymentTerm.isActive ||
      partner.paymentTerm.lines.length === 0
    ) {
      throw new GraphQLError(t('errors.credit.noTerm'), {
        extensions: { code: 'FAILED_PRECONDITION' },
      });
    }

    const dueDate = computeDueDate(
      options.asOf ?? this.now(),
      partner.paymentTerm.lines,
    );
    const check = exceedsLimit(
      partner.currentBalanceUsd,
      total,
      partner.creditLimitUsd,
    );

    if (!check.exceeded) {
      await this.repo.applyCreditUsage(tx, partner.id, {
        newBalanceUsd: check.projectedUsd.toFixed(2),
      });
      return {
        paymentTermId: partner.paymentTerm.id,
        dueDate,
        balanceDueUsd: total.toFixed(2),
        creditOverrideBy: null,
        creditOverrideReason: null,
      };
    }

    const override = options.override;
    if (!override) {
      throw creditLimitExceededError(check);
    }

    if (!options.canOverride) {
      throw new GraphQLError(t('errors.auth.forbidden'), {
        extensions: {
          code: 'FORBIDDEN',
          required: ['credit.limit.override'],
        },
      });
    }

    const reason = parseMandatoryReason(override.reason);

    if (override.decision === CreditOverrideDecision.REJECT) {
      const gqlError = creditLimitExceededError(check, { decision: 'REJECT' });
      throw new CreditOverrideRejectedError(
        options.salePublicId ?? partner.publicId,
        {
          creditLimitUsd: check.limitUsd.toFixed(2),
          currentBalanceUsd: check.balanceUsd.toFixed(2),
        },
        {
          decision: 'REJECT',
          attemptedSaleUsd: total.toFixed(2),
          excessUsd: check.excessUsd.toFixed(2),
          partnerPublicId: partner.publicId,
        },
        reason,
        gqlError,
      );
    }

    if (override.decision !== CreditOverrideDecision.EXTEND) {
      throw validationError('decision', 'INVALID');
    }

    const newLimit =
      override.newLimitUsd !== undefined &&
      override.newLimitUsd !== null &&
      override.newLimitUsd !== ''
        ? parseCreditLimit(override.newLimitUsd, 'newLimitUsd')
        : check.projectedUsd;

    if (newLimit.lt(check.projectedUsd)) {
      throw validationError('newLimitUsd', 'INVALID');
    }

    await this.repo.applyCreditUsage(tx, partner.id, {
      newBalanceUsd: check.projectedUsd.toFixed(2),
      newCreditLimitUsd: newLimit.toFixed(2),
    });

    await this.audit.record(
      options.actor,
      {
        action: 'APPROVE',
        entityName: 'Partner',
        entityPublicId: partner.publicId,
        oldValues: {
          creditLimitUsd: check.limitUsd.toFixed(2),
          currentBalanceUsd: check.balanceUsd.toFixed(2),
        },
        newValues: {
          creditLimitUsd: newLimit.toFixed(2),
          currentBalanceUsd: check.projectedUsd.toFixed(2),
          decision: 'EXTEND',
          ...(options.salePublicId ? { salePublicId: options.salePublicId } : {}),
        },
        reason,
      },
      tx,
    );

    return {
      paymentTermId: partner.paymentTerm.id,
      dueDate,
      balanceDueUsd: total.toFixed(2),
      creditOverrideBy: options.actor.userId,
      creditOverrideReason: reason,
    };
  }

  /**
   * Persists the audit record of a REJECT credit override decision in its own committed transaction
   * after the failed confirmation transaction rolled back (AF-01 RF-04).
   */
  async recordCreditRejection(
    actor: AuditActor,
    rejection: CreditOverrideRejectedError,
  ): Promise<void> {
    await this.transactions.run(async (tx) => {
      await this.audit.record(
        actor,
        {
          action: 'REJECT',
          entityName: 'Sale',
          entityPublicId: rejection.auditTargetPublicId,
          oldValues: rejection.auditOldValues,
          newValues: rejection.auditNewValues,
          reason: rejection.reason,
        },
        tx,
      );
    });
  }
}
