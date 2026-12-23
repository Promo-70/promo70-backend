import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type WarrantyClaim } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { ReceivingService } from '../inventory/receiving.service.js';
import { CancelSaleService } from '../sales/cancel-sale.service.js';
import {
  AFTER_SALES_REPOSITORY,
  type AfterSalesRepository,
} from './after-sales.repository.js';
import {
  canTransition,
  isClosedClaim,
  parseResolutionNotes,
  parseResolutionType,
  parseUuid,
  parseVerifiedCause,
} from './after-sales.rules.js';
import type {
  EvaluateWarrantyClaimInput,
  ReceiveWarrantyItemInput,
  ResolveWarrantyClaimInput,
} from './after-sales.types.js';

/**
 * Post-sale warranty claim custody receipt, technical evaluation, and resolution (SC-02).
 * All stock movements go through ReceivingService / InventoryService (RT-04), and partial
 * credit notes reuse CancelSaleService from GC-10 (RT-05) preserving the original sale rate.
 */
@Injectable()
export class ClaimEvaluationService {
  /** Clock, replaceable in tests. */
  now = () => new Date();

  constructor(
    @Inject(AFTER_SALES_REPOSITORY)
    private readonly repo: AfterSalesRepository,
    private readonly receiving: ReceivingService,
    private readonly cancelSale: CancelSaleService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /**
   * RF-01: Receives the claimed item into a CUSTODY stock location via INCOMING_RETURN picking
   * (WARRANTY_CUSTODY) and transitions WarrantyClaim from UNDER_REVIEW -> IN_CUSTODY.
   * Idempotent by `pickingPublicId`.
   */
  async receiveWarrantyItem(
    input: ReceiveWarrantyItemInput,
    actor: AuditActor,
  ): Promise<WarrantyClaim> {
    const claimPublicId = parseUuid(input.claimPublicId, 'claimPublicId');
    const pickingPublicId = parseUuid(input.pickingPublicId, 'pickingPublicId');
    if (input.destLocationId == null) {
      throw validationError('destLocationId', 'REQUIRED');
    }
    const destLocationId = input.destLocationId;

    return this.transactions.run(async (tx) => {
      const found = await this.repo.findClaimByPublicId(claimPublicId, tx);
      if (!found) throw notFoundError();

      await this.repo.lockClaim(tx, found.id);
      const claim = (await this.repo.findClaimByPublicId(claimPublicId, tx))!;

      // Idempotency check on pickingPublicId before transition validation
      const existingPicking = await this.repo.findPickingByPublicId(
        pickingPublicId,
        tx,
      );
      if (existingPicking) {
        if (
          existingPicking.pickingType === 'INCOMING_RETURN' &&
          existingPicking.warrantyClaimId === claim.id
        ) {
          return claim;
        }
        throw conflictError(
          'pickingPublicId',
          t('errors.transaction.idempotencyMismatch'),
        );
      }

      if (!canTransition(claim.status, 'IN_CUSTODY')) {
        throw conflictError(
          'status',
          t('errors.afterSales.invalidTransition', {
            args: { from: claim.status, to: 'IN_CUSTODY' },
          }),
        );
      }

      await this.receiving.receiveReturnInTx(
        tx,
        {
          publicId: pickingPublicId,
          warrantyClaimId: claim.publicId,
          destLocationId,
          lines: [
            {
              productId: claim.productId,
              doneQty: new Prisma.Decimal(claim.claimedQty.toString()).toFixed(3),
              locationId: destLocationId,
              lotId: input.lotId ?? null,
              condition: 'IN_CUSTODY',
            },
          ],
        },
        actor,
      );

      const now = this.now();
      const updated = await this.repo.updateClaim(tx, claim.id, {
        status: 'IN_CUSTODY',
        updatedAt: now,
      });

      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'WarrantyClaim',
          entityPublicId: updated.publicId,
          oldValues: { status: claim.status },
          newValues: {
            status: updated.status,
            pickingPublicId,
            destLocationId: destLocationId.toString(),
          },
        },
        tx,
      );

      return updated;
    });
  }

  /**
   * RF-02: Records the verified technical cause and evaluator without modifying
   * `customerDeclaredReason` (RN-12). Requires claim to be in IN_CUSTODY.
   */
  async evaluateWarrantyClaim(
    input: EvaluateWarrantyClaimInput,
    actor: AuditActor,
  ): Promise<WarrantyClaim> {
    const claimPublicId = parseUuid(input.claimPublicId, 'claimPublicId');
    const verifiedTechnicalCause = parseVerifiedCause(
      input.verifiedTechnicalCause,
    );

    return this.transactions.run(async (tx) => {
      const found = await this.repo.findClaimByPublicId(claimPublicId, tx);
      if (!found) throw notFoundError();

      await this.repo.lockClaim(tx, found.id);
      const claim = (await this.repo.findClaimByPublicId(claimPublicId, tx))!;

      if (isClosedClaim(claim.status)) {
        throw conflictError('status', t('errors.afterSales.alreadyResolved'));
      }
      if (claim.status !== 'IN_CUSTODY') {
        throw conflictError(
          'status',
          t('errors.afterSales.invalidTransition', {
            args: { from: claim.status, to: 'IN_CUSTODY' },
          }),
        );
      }

      const now = this.now();
      const updated = await this.repo.updateClaim(tx, claim.id, {
        verifiedTechnicalCause,
        evaluatedBy: actor.userId,
        updatedAt: now,
      });

      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'WarrantyClaim',
          entityPublicId: updated.publicId,
          oldValues: {
            verifiedTechnicalCause: claim.verifiedTechnicalCause,
            evaluatedBy: claim.evaluatedBy?.toString() ?? null,
          },
          newValues: {
            verifiedTechnicalCause: updated.verifiedTechnicalCause,
            evaluatedBy: actor.userId.toString(),
          },
        },
        tx,
      );

      return updated;
    });
  }

  /**
   * RF-03..RF-05: Resolves a claim with CREDIT_NOTE, REPLACEMENT, or REJECTED.
   * Locks the claim row; idempotent by `creditNotePublicId` for CREDIT_NOTE resolutions.
   * For CREDIT_NOTE, emits an Invoice NC via GC-10's CancelSaleService preserving the
   * original sale's Invoice.rate and rateId (RN-13) and updates customer balance.
   */
  async resolveWarrantyClaim(
    input: ResolveWarrantyClaimInput,
    actor: AuditActor,
  ): Promise<WarrantyClaim> {
    const claimPublicId = parseUuid(input.claimPublicId, 'claimPublicId');
    const resolutionType = parseResolutionType(input.resolutionType);
    const resolutionNotes = parseResolutionNotes(input.resolutionNotes);
    const creditNotePublicId =
      resolutionType === 'CREDIT_NOTE'
        ? parseUuid(input.creditNotePublicId, 'creditNotePublicId')
        : input.creditNotePublicId
          ? parseUuid(input.creditNotePublicId, 'creditNotePublicId')
          : null;

    return this.transactions.run(async (tx) => {
      const ctx = await this.repo.findClaimWithContext(claimPublicId, tx);
      if (!ctx) throw notFoundError();

      await this.repo.lockClaim(tx, ctx.claim.id);
      const lockedCtx = (await this.repo.findClaimWithContext(
        claimPublicId,
        tx,
      ))!;
      const claim = lockedCtx.claim;

      // Idempotency check on creditNotePublicId
      if (creditNotePublicId) {
        const existingNc = await this.repo.findInvoiceByPublicId(
          creditNotePublicId,
          tx,
        );
        if (existingNc) {
          if (
            existingNc.warrantyClaimId === claim.id &&
            claim.status === 'RESOLVED' &&
            claim.resolutionType === 'CREDIT_NOTE'
          ) {
            return claim;
          }
          throw conflictError(
            'creditNotePublicId',
            t('errors.sales.creditNoteInUse'),
          );
        }
      }

      if (isClosedClaim(claim.status)) {
        throw conflictError('status', t('errors.afterSales.alreadyResolved'));
      }

      const now = this.now();

      if (resolutionType === 'REJECTED') {
        if (!canTransition(claim.status, 'REJECTED')) {
          throw conflictError(
            'status',
            t('errors.afterSales.invalidTransition', {
              args: { from: claim.status, to: 'REJECTED' },
            }),
          );
        }

        const updated = await this.repo.updateClaim(tx, claim.id, {
          status: 'REJECTED',
          resolutionType: 'REJECTED',
          resolutionNotes,
          evaluatedBy: claim.evaluatedBy ?? actor.userId,
          resolvedAt: now,
          updatedAt: now,
        });

        await this.audit.record(
          actor,
          {
            action: 'REJECT',
            entityName: 'WarrantyClaim',
            entityPublicId: updated.publicId,
            oldValues: { status: claim.status },
            newValues: {
              status: updated.status,
              resolutionType: updated.resolutionType,
              resolutionNotes: updated.resolutionNotes,
            },
            reason: resolutionNotes,
          },
          tx,
        );

        return updated;
      }

      // CREDIT_NOTE or REPLACEMENT: must transition IN_CUSTODY -> APPROVED -> RESOLVED
      if (
        !canTransition(claim.status, 'APPROVED') &&
        !canTransition(claim.status, 'RESOLVED')
      ) {
        throw conflictError(
          'status',
          t('errors.afterSales.invalidTransition', {
            args: { from: claim.status, to: 'APPROVED' },
          }),
        );
      }

      let creditNoteMeta: {
        creditNoteNumber: string;
        creditNotePublicId: string;
        totalUsd: string;
        rate: string;
      } | null = null;

      if (resolutionType === 'CREDIT_NOTE') {
        const nc = await this.cancelSale.issueWarrantyCreditNoteInTx(tx, {
          saleId: claim.saleId,
          salePublicId: lockedCtx.salePublicId,
          warrantyClaimId: claim.id,
          warrantyClaimPublicId: claim.publicId,
          productId: claim.productId,
          claimedQty: new Prisma.Decimal(claim.claimedQty.toString()),
          unitPriceUsd: new Prisma.Decimal(lockedCtx.unitPriceUsd.toString()),
          creditNotePublicId: creditNotePublicId!,
          reason: resolutionNotes,
          actor,
          now,
        });
        creditNoteMeta = {
          creditNoteNumber: nc.documentNumber,
          creditNotePublicId: nc.publicId,
          totalUsd: nc.totalUsd.toString(),
          rate: nc.rate.toString(),
        };
      }

      const updated = await this.repo.updateClaim(tx, claim.id, {
        status: 'RESOLVED',
        resolutionType,
        resolutionNotes,
        evaluatedBy: claim.evaluatedBy ?? actor.userId,
        resolvedAt: now,
        updatedAt: now,
      });

      await this.audit.record(
        actor,
        {
          action: 'APPROVE',
          entityName: 'WarrantyClaim',
          entityPublicId: updated.publicId,
          oldValues: { status: claim.status },
          newValues: {
            status: updated.status,
            resolutionType: updated.resolutionType,
            resolutionNotes: updated.resolutionNotes,
            ...(creditNoteMeta ?? {}),
          },
          reason: resolutionNotes,
        },
        tx,
      );

      return updated;
    });
  }
}
