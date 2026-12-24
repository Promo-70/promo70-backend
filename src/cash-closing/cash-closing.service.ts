import { Inject, Injectable, Logger } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import {
  CASH_CLOSING_NOTIFIER,
  type CashClosingNotifier,
} from './cash-closing-notifier.js';
import {
  CASH_CLOSING_REPOSITORY,
  type CashClosingRepository,
  type CashClosingSessionRow,
  type NewCashClosingLine,
} from './cash-closing.repository.js';
import {
  assertSessionUuid,
  bucketKey,
  difference,
  exceedsTolerance,
  expectedByCurrencyAndMethod,
  parseAuthorizationReason,
  parseCountedAmount,
} from './cash-closing.rules.js';
import type {
  CashClosingPreview,
  CashClosingReport,
  ConfirmCashClosingInput,
} from './cash-closing.types.js';

export interface CashClosingCaller {
  actor: AuditActor;
  /** Holds cashclosing.difference.authorize: may also close another cashier's session. */
  canAuthorize: boolean;
}

/**
 * A cashier closes only their own session; closing someone else's (or authorizing its difference)
 * needs cashclosing.difference.authorize (AF-05 F7).
 */
function assertMaySession(
  session: { cashierId: bigint },
  caller: CashClosingCaller,
): void {
  if (session.cashierId === caller.actor.userId || caller.canAuthorize) return;
  throw new GraphQLError(t('errors.cashClosing.notOwnSession'), {
    extensions: {
      code: 'FORBIDDEN',
      required: ['cashclosing.difference.authorize'],
    },
  });
}

/**
 * POS session cash closing separated strictly by currency and payment method (AF-05, RN-20).
 * Tolerances are read exclusively from SystemParameter (`CASH_DIFF_TOLERANCE_USD`, `CASH_DIFF_TOLERANCE_VES`).
 */
@Injectable()
export class CashClosingService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  private readonly logger = new Logger(CashClosingService.name);

  constructor(
    @Inject(CASH_CLOSING_REPOSITORY)
    private readonly repo: CashClosingRepository,
    private readonly params: SystemParameterService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    @Inject(CASH_CLOSING_NOTIFIER)
    private readonly notifier: CashClosingNotifier,
  ) {}

  /**
   * Moves an OPEN POS session to CLOSING_CONTROL and returns expected totals grouped by
   * `(paymentMethod, currency)` from VERIFIED payments (RF-01, RF-02, RF-08).
   */
  async startCashClosing(
    posSessionPublicId: string,
    caller: CashClosingCaller,
  ): Promise<CashClosingPreview> {
    const actor = caller.actor;
    const cleanId = assertSessionUuid(posSessionPublicId);

    return this.transactions.run(async (tx) => {
      const found = await this.repo.findSessionByPublicId(cleanId, tx);
      if (!found) throw notFoundError();

      assertMaySession(found, caller);

      await this.repo.lockSession(tx, found.id);
      const session = (await this.repo.findSessionByPublicId(cleanId, tx))!;
      if (session.status !== 'OPEN') {
        throw conflictError(
          'posSessionPublicId',
          t('errors.cashClosing.invalidState'),
        );
      }

      const now = this.now();
      const transitioned = await this.repo.markClosingControlConditional(
        tx,
        session.id,
        now,
      );
      if (!transitioned) {
        throw conflictError(
          'posSessionPublicId',
          t('errors.cashClosing.invalidState'),
        );
      }

      const [verifiedPayments, pendingPaymentsCount] = await Promise.all([
        this.repo.verifiedPaymentsForSession(session.id, tx),
        this.repo.countReportedPaymentsForSession(session.id, tx),
      ]);
      const expected = expectedByCurrencyAndMethod(verifiedPayments);

      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'POSSession',
          entityPublicId: session.publicId,
          oldValues: { status: 'OPEN' },
          newValues: {
            status: 'CLOSING_CONTROL',
            pendingPaymentsCount,
          },
        },
        tx,
      );

      return {
        posSessionPublicId: session.publicId,
        status: 'CLOSING_CONTROL',
        pendingPaymentsCount,
        lines: expected.map((b) => ({
          paymentMethodCode: b.paymentMethodCode,
          paymentMethodName: b.paymentMethodName,
          currencyCode: b.currencyCode,
          expectedAmount: b.expectedAmount.toFixed(2),
        })),
      };
    });
  }

  /**
   * Confirms a cash closing from CLOSING_CONTROL (RF-03..RF-09):
   * - Reads USD & VES tolerances from SystemParameter (fails if missing; never assumes defaults).
   * - Locks POSSession and closes conditionally so concurrent confirmations allow only one winner.
   * - If any line exceeds its currency tolerance without authorization, notifies management and
   *   throws `DIFFERENCE_AUTHORIZATION_REQUIRED` with per-line details.
   * - Authorization requires `cashclosing.difference.authorize`, mandatory reason (RN-18), and
   *   separation of duties (`authorizer !== cashier`, RF-07).
   */
  async confirmCashClosing(
    input: ConfirmCashClosingInput,
    caller: CashClosingCaller,
  ): Promise<CashClosingReport> {
    const cleanId = assertSessionUuid(input.posSessionPublicId);
    const rawLines = input.lines ?? [];
    if (!Array.isArray(rawLines)) {
      throw validationError('lines', 'INVALID');
    }

    const declared = new Map<
      string,
      {
        paymentMethodCode: string;
        currencyCode: string;
        countedAmount: Prisma.Decimal;
      }
    >();
    for (const line of rawLines) {
      const paymentMethodCode =
        typeof line.paymentMethodCode === 'string'
          ? line.paymentMethodCode.trim().toUpperCase()
          : '';
      const currencyCode =
        typeof line.currencyCode === 'string'
          ? line.currencyCode.trim().toUpperCase()
          : '';
      if (!paymentMethodCode) {
        throw validationError('paymentMethodCode', 'REQUIRED');
      }
      if (!currencyCode) {
        throw validationError('currencyCode', 'REQUIRED');
      }
      const countedAmount = parseCountedAmount(line.countedAmount);
      const key = bucketKey(paymentMethodCode, currencyCode);
      if (declared.has(key)) {
        throw validationError('lines', 'INVALID');
      }
      declared.set(key, { paymentMethodCode, currencyCode, countedAmount });
    }

    // RT-04: tolerances MUST come from SystemParameter; fail clearly if missing
    const tolerances = await this.loadTolerances();

    let pendingAuthNotification: {
      posSessionPublicId: string;
      posCode: string;
      exceedingLines: Array<{
        paymentMethodCode: string;
        currencyCode: string;
        differenceAmount: string;
      }>;
    } | null = null;

    try {
      return await this.transactions.run(async (tx) => {
        const found = await this.repo.findSessionByPublicId(cleanId, tx);
        if (!found) throw notFoundError();

        assertMaySession(found, caller);

        await this.repo.lockSession(tx, found.id);
        const session = (await this.repo.findSessionByPublicId(cleanId, tx))!;
        if (session.status !== 'CLOSING_CONTROL') {
          throw conflictError(
            'posSessionPublicId',
            t('errors.cashClosing.invalidState'),
          );
        }

        const verified = await this.repo.verifiedPaymentsForSession(
          session.id,
          tx,
        );
        const expectedBuckets = expectedByCurrencyAndMethod(verified);
        const expectedByKey = new Map(
          expectedBuckets.map((b) => [
            bucketKey(b.paymentMethodCode, b.currencyCode),
            b,
          ]),
        );

        const allKeys = new Set([...expectedByKey.keys(), ...declared.keys()]);
        const computedLines: Array<{
          paymentMethodId: bigint;
          paymentMethodCode: string;
          currencyId: bigint;
          currencyCode: string;
          expectedAmount: Prisma.Decimal;
          countedAmount: Prisma.Decimal;
          differenceAmount: Prisma.Decimal;
          exceeds: boolean;
        }> = [];

        for (const key of allKeys) {
          const exp = expectedByKey.get(key);
          const decl = declared.get(key);
          let paymentMethodId: bigint;
          let paymentMethodCode: string;
          let currencyId: bigint;
          let currencyCode: string;
          let expectedAmount: Prisma.Decimal;

          if (exp) {
            paymentMethodId = exp.paymentMethodId;
            paymentMethodCode = exp.paymentMethodCode;
            currencyId = exp.currencyId;
            currencyCode = exp.currencyCode;
            expectedAmount = exp.expectedAmount;
          } else {
            const lookup = await this.repo.findMethodAndCurrency(
              decl!.paymentMethodCode,
              decl!.currencyCode,
              tx,
            );
            if (!lookup) {
              throw validationError('paymentMethodCode', 'INVALID');
            }
            paymentMethodId = lookup.paymentMethodId;
            paymentMethodCode = lookup.paymentMethodCode;
            currencyId = lookup.currencyId;
            currencyCode = lookup.currencyCode;
            expectedAmount = new Prisma.Decimal('0.00');
          }

          const countedAmount = decl
            ? decl.countedAmount
            : new Prisma.Decimal('0.00');
          const diff = difference(countedAmount, expectedAmount);
          const tolerance = this.toleranceForCurrency(currencyCode, tolerances);
          const exceeds = exceedsTolerance(diff, tolerance);

          computedLines.push({
            paymentMethodId,
            paymentMethodCode,
            currencyId,
            currencyCode,
            expectedAmount,
            countedAmount,
            differenceAmount: diff,
            exceeds,
          });
        }

        const exceeding = computedLines.filter((l) => l.exceeds);
        let status: 'CLOSED_MATCHED' | 'CLOSED_WITH_DIFFERENCE' =
          'CLOSED_MATCHED';
        let authorizedBy: bigint | null = null;
        let authorizationReason: string | null = null;

        if (exceeding.length > 0) {
          if (!input.authorization) {
            pendingAuthNotification = {
              posSessionPublicId: session.publicId,
              posCode: session.posCode,
              exceedingLines: exceeding.map((l) => ({
                paymentMethodCode: l.paymentMethodCode,
                currencyCode: l.currencyCode,
                differenceAmount: l.differenceAmount.toFixed(2),
              })),
            };
            throw new GraphQLError(
              t('errors.cashClosing.authorizationRequired'),
              {
                extensions: {
                  code: 'DIFFERENCE_AUTHORIZATION_REQUIRED',
                  details: {
                    lines: exceeding.map((l) => ({
                      paymentMethodCode: l.paymentMethodCode,
                      currencyCode: l.currencyCode,
                      expectedAmount: l.expectedAmount.toFixed(2),
                      countedAmount: l.countedAmount.toFixed(2),
                      differenceAmount: l.differenceAmount.toFixed(2),
                    })),
                  },
                },
              },
            );
          }

          if (!caller.canAuthorize) {
            throw new GraphQLError(t('errors.auth.forbidden'), {
              extensions: {
                code: 'FORBIDDEN',
                required: ['cashclosing.difference.authorize'],
              },
            });
          }

          if (caller.actor.userId === session.cashierId) {
            throw conflictError(
              'authorization',
              t('errors.cashClosing.sameCashier'),
            );
          }

          authorizationReason = parseAuthorizationReason(
            input.authorization.reason,
          );
          authorizedBy = caller.actor.userId;
          status = 'CLOSED_WITH_DIFFERENCE';
        }

        const closedAt = this.now();
        const linesToPersist: NewCashClosingLine[] = computedLines.map((l) => ({
          paymentMethodId: l.paymentMethodId,
          currencyId: l.currencyId,
          expectedAmount: l.expectedAmount.toFixed(2),
          countedAmount: l.countedAmount.toFixed(2),
          differenceAmount: l.differenceAmount.toFixed(2),
        }));

        const closed = await this.repo.closeSessionConditional(tx, session.id, {
          status,
          closedAt,
          differenceAuthorizedBy: authorizedBy,
          differenceAuthorizationReason: authorizationReason,
          lines: linesToPersist,
        });
        if (!closed) {
          throw conflictError(
            'posSessionPublicId',
            t('errors.cashClosing.invalidState'),
          );
        }

        await this.audit.record(
          caller.actor,
          {
            action: status === 'CLOSED_WITH_DIFFERENCE' ? 'APPROVE' : 'UPDATE',
            entityName: 'POSSession',
            entityPublicId: session.publicId,
            oldValues: { status: 'CLOSING_CONTROL' },
            newValues: {
              status,
              closedAt: closedAt.toISOString(),
              differenceAuthorizedBy: authorizedBy?.toString() ?? null,
              lines: computedLines.map((l) => ({
                paymentMethodCode: l.paymentMethodCode,
                currencyCode: l.currencyCode,
                expectedAmount: l.expectedAmount.toFixed(2),
                countedAmount: l.countedAmount.toFixed(2),
                differenceAmount: l.differenceAmount.toFixed(2),
              })),
            },
            reason: authorizationReason ?? undefined,
          },
          tx,
        );

        const refreshed = (await this.repo.findSessionByPublicId(
          session.publicId,
          tx,
        ))!;
        return toReport(refreshed);
      });
    } catch (error) {
      if (pendingAuthNotification) {
        try {
          await this.notifier.differencePendingAuthorization(
            pendingAuthNotification,
          );
        } catch (notifyErr) {
          this.logger.warn(
            `Cash closing notification failed: ${notifyErr instanceof Error ? notifyErr.message : String(notifyErr)}`,
          );
        }
      }
      throw error;
    }
  }

  /** Returns the cash closing report for a POS session (RF-09). */
  async cashClosingReport(posSessionPublicId: string): Promise<CashClosingReport> {
    const cleanId = assertSessionUuid(posSessionPublicId);
    const session = await this.repo.findSessionByPublicId(cleanId);
    if (!session) throw notFoundError();
    return toReport(session);
  }

  private async loadTolerances(): Promise<{
    USD: Prisma.Decimal;
    VES: Prisma.Decimal;
  }> {
    try {
      const [usd, ves] = await Promise.all([
        this.params.get('CASH_DIFF_TOLERANCE_USD'),
        this.params.get('CASH_DIFF_TOLERANCE_VES'),
      ]);
      if (usd == null || ves == null) {
        throw new Error('Missing tolerance');
      }
      return {
        USD: new Prisma.Decimal(usd),
        VES: new Prisma.Decimal(ves),
      };
    } catch {
      throw conflictError(
        'tolerance',
        t('errors.cashClosing.toleranceMissing'),
      );
    }
  }

  private toleranceForCurrency(
    currencyCode: string,
    tolerances: { USD: Prisma.Decimal; VES: Prisma.Decimal },
  ): Prisma.Decimal {
    if (currencyCode === 'USD') return tolerances.USD;
    if (currencyCode === 'VES') return tolerances.VES;
    throw conflictError('tolerance', t('errors.cashClosing.toleranceMissing'));
  }
}

function toReport(session: CashClosingSessionRow): CashClosingReport {
  return {
    posSessionPublicId: session.publicId,
    posCode: session.posCode,
    status: session.status,
    cashierId: session.cashierId,
    openedAt: session.openedAt,
    closedAt: session.closedAt,
    differenceAuthorizedBy: session.differenceAuthorizedBy,
    differenceAuthorizationReason: session.differenceAuthorizationReason,
    lines: session.lines.map((l) => ({
      paymentMethodCode: l.paymentMethodCode,
      paymentMethodName: l.paymentMethodName,
      currencyCode: l.currencyCode,
      expectedAmount: new Prisma.Decimal(l.expectedAmount).toFixed(2),
      countedAmount: new Prisma.Decimal(l.countedAmount).toFixed(2),
      differenceAmount: new Prisma.Decimal(l.differenceAmount).toFixed(2),
    })),
  };
}
