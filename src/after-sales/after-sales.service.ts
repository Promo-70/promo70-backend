import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { TransactionService } from '../common/transaction.js';
import { Prisma, type WarrantyClaim, type WarrantyStatus } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  AFTER_SALES_REPOSITORY,
  type AfterSalesRepository,
} from './after-sales.repository.js';
import {
  availableToClaim,
  coverageDeadline,
  formatClaimNumber,
  isWithinCoverage,
  parseClaimedQty,
  parseClaimReason,
  parseEvidenceUrls,
  parseUuid,
} from './after-sales.rules.js';
import type { OpenWarrantyClaimInput } from './after-sales.types.js';

export interface AfterSalesCaller {
  actor: AuditActor;
  partnerId: bigint | null;
  canCreateAny: boolean;
  canReadAny: boolean;
}

/**
 * Post-sale warranty/return claim intake and tracking (SC-01).
 * Locks the Sale and then the SaleLine inside the transaction so concurrent claims never exceed
 * bought quantity and never race the annulment of the sale (GC-10).
 */
@Injectable()
export class AfterSalesService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  constructor(
    @Inject(AFTER_SALES_REPOSITORY)
    private readonly repo: AfterSalesRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /**
   * Opens a WarrantyClaim in UNDER_REVIEW linked to a confirmed sale line (RF-01..RF-06).
   * Idempotent by client `publicId` (UUIDv7).
   */
  async openWarrantyClaim(
    input: OpenWarrantyClaimInput,
    caller: AfterSalesCaller,
  ): Promise<WarrantyClaim> {
    const publicId = parseUuid(input.publicId, 'publicId');
    const saleLinePublicId = parseUuid(
      input.saleLinePublicId,
      'saleLinePublicId',
    );
    const claimedQty = parseClaimedQty(input.claimedQty);
    const reason = parseClaimReason(input.reason);
    const evidenceUrls = parseEvidenceUrls(input.evidenceUrls);

    return this.transactions.run(async (tx) => {
      const found = await this.repo.findSaleLineForClaim(saleLinePublicId, tx);
      if (!found) throw notFoundError();

      // RF-04: customer can only claim on their own sales; staff with aftersales.claim.create can
      // act on behalf. Someone else's sale line answers NOT_FOUND, as if it did not exist.
      if (!caller.canCreateAny && found.saleCustomerId !== caller.partnerId) {
        throw notFoundError();
      }

      // Lock the Sale (same order as its annulment, GC-10) and then the SaleLine before checking
      // idempotency/available qty, so concurrent claims serialize (RT-05) and a claim never opens
      // on a sale being annulled. The status is read again after the locks.
      await this.repo.lockSale(tx, found.saleId);
      await this.repo.lockSaleLine(tx, found.id);
      const line = (await this.repo.findSaleLineForClaim(
        saleLinePublicId,
        tx,
      ))!;

      return idempotent(publicId, {
        find: () => this.repo.findClaimByPublicId(publicId, tx),
        same: (existing) =>
          existing.saleLineId === line.id &&
          existing.customerId === line.saleCustomerId &&
          new Prisma.Decimal(existing.claimedQty.toString()).equals(claimedQty),
        create: async () => {
          // RF-05: sale must be CONFIRMED (not QUOTATION or CANCELLED)
          if (line.saleStatus !== 'CONFIRMED') {
            throw conflictError(
              'saleLine',
              t('errors.afterSales.saleNotClaimable'),
            );
          }

          // RF-02: coverage window from deliveredAt (or confirmedAt for counter sales)
          const referenceDate = line.deliveredAt ?? line.confirmedAt;
          if (!referenceDate) {
            throw conflictError(
              'saleLine',
              t('errors.afterSales.saleNotClaimable'),
            );
          }

          const now = this.now();
          const deadline = coverageDeadline(
            referenceDate,
            line.warrantyCoverageDays,
          );
          if (!isWithinCoverage(now, deadline)) {
            throw conflictError(
              'saleLine',
              t('errors.afterSales.outOfCoverage', {
                args: {
                  days: line.warrantyCoverageDays,
                  deadline: deadline.toISOString().slice(0, 10),
                },
              }),
            );
          }

          // RF-03: sum active (non-rejected) claims on this line
          const alreadyClaimed = await this.repo.sumActiveClaimedQty(
            line.id,
            tx,
          );
          const available = availableToClaim(line.boughtQty, alreadyClaimed);
          if (claimedQty.gt(available)) {
            throw conflictError(
              'claimedQty',
              t('errors.afterSales.qtyExceeded', {
                args: { available: available.toFixed(3) },
              }),
            );
          }

          const seq = await this.repo.nextClaimSequence(tx);
          const claim = await this.repo.createClaim(tx, {
            publicId,
            claimNumber: formatClaimNumber(seq, now),
            saleId: line.saleId,
            saleLineId: line.id,
            customerId: line.saleCustomerId,
            productId: line.productId,
            claimedQty: claimedQty.toFixed(3),
            customerDeclaredReason: reason,
            evidenceUrls,
          });

          await this.audit.record(
            caller.actor,
            {
              action: 'CREATE',
              entityName: 'WarrantyClaim',
              entityPublicId: claim.publicId,
              newValues: {
                claimNumber: claim.claimNumber,
                salePublicId: line.salePublicId,
                saleLinePublicId: line.publicId,
                claimedQty: claimedQty.toFixed(3),
                status: claim.status,
              },
            },
            tx,
          );

          return claim;
        },
      });
    });
  }

  myWarrantyClaims(
    caller: AfterSalesCaller,
    skip?: number | null,
    take?: number | null,
  ): Promise<WarrantyClaim[]> {
    if (caller.partnerId == null) return Promise.resolve([]);
    const p = page(skip, take);
    return this.repo.listClaims({ customerId: caller.partnerId }, p.skip, p.take);
  }

  async warrantyClaim(
    publicId: string,
    caller: AfterSalesCaller,
  ): Promise<WarrantyClaim> {
    const cleanId = parseUuid(publicId, 'publicId');
    const claim = await this.repo.findClaimByPublicId(cleanId);
    // Someone else's claim answers NOT_FOUND, as if it did not exist.
    if (!claim || (!caller.canReadAny && claim.customerId !== caller.partnerId))
      throw notFoundError();
    return claim;
  }

  warrantyClaims(
    status?: WarrantyStatus | null,
    skip?: number | null,
    take?: number | null,
  ): Promise<WarrantyClaim[]> {
    const p = page(skip, take);
    return this.repo.listClaims({ status: status ?? null }, p.skip, p.take);
  }
}
