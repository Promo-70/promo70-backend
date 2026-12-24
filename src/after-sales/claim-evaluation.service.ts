import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type WarrantyClaim } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  InventoryService,
  type ClaimRef,
} from '../inventory/inventory.service.js';
import { ReceivingService } from '../inventory/receiving.service.js';
import { CancelSaleService } from '../sales/cancel-sale.service.js';
import {
  AFTER_SALES_REPOSITORY,
  type AfterSalesRepository,
} from './after-sales.repository.js';
import {
  canTransition,
  isClosedClaim,
  parseQty,
  parseResolutionNotes,
  parseResolutionType,
  parseUuid,
  parseVerifiedCause,
  type WarrantyResolutionType,
} from './after-sales.rules.js';
import type {
  EvaluateWarrantyClaimInput,
  ReceiveWarrantyItemInput,
  ResolveWarrantyClaimInput,
} from './after-sales.types.js';

/**
 * A resolution moves stock, may issue an NC and writes several audit entries in one transaction,
 * and a concurrent request for the same sale waits for its lock: more than the default 10 s, as
 * the counter sale confirmation (GC-03).
 */
const RESOLVE_TIMEOUT_MS = 30_000;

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
    private readonly inventory: InventoryService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /**
   * RF-01: Receives the claimed item into a CUSTODY stock location via INCOMING_RETURN picking
   * (WARRANTY_CUSTODY). `qty` defaults to every unit still pending; the claim moves
   * UNDER_REVIEW -> IN_CUSTODY once all claimed units are back (a partial receipt leaves it
   * UNDER_REVIEW). Units received earlier with `receiveReturn` (SE-07) count too: repeating it with
   * the publicId of that picking moves the claim if they were all. Idempotent by `pickingPublicId`.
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
    const qty =
      input.qty == null || input.qty === '' ? null : parseQty(input.qty, 'qty');

    return this.transactions.run(async (tx) => {
      const found = await this.repo.findClaimByPublicId(claimPublicId, tx);
      if (!found) throw notFoundError();

      await this.repo.lockClaim(tx, found.id);
      const claim = (await this.repo.findClaimByPublicId(claimPublicId, tx))!;
      const current = async () =>
        (await this.repo.findClaimByPublicId(claimPublicId, tx))!;

      // Idempotency check on pickingPublicId before transition validation
      const existingPicking = await this.repo.findPickingByPublicId(
        pickingPublicId,
        tx,
      );
      if (existingPicking) {
        if (
          existingPicking.pickingType !== 'INCOMING_RETURN' ||
          existingPicking.warrantyClaimId !== claim.id
        ) {
          throw conflictError(
            'pickingPublicId',
            t('errors.transaction.idempotencyMismatch'),
          );
        }
        // A retry, or a receipt made with receiveReturn: the claim catches up with its stock.
        await this.receiving.syncClaimCustody(tx, claim.publicId, actor);
        return current();
      }

      if (claim.status !== 'UNDER_REVIEW') {
        throw conflictError(
          'status',
          t('errors.afterSales.invalidTransition', {
            args: { from: claim.status, to: 'IN_CUSTODY' },
          }),
        );
      }

      const pending = new Prisma.Decimal(claim.claimedQty.toString()).minus(
        await this.repo.returnedQty(claim.id, tx),
      );
      if (pending.lte(0)) {
        // Every unit already came back through receiveReturn (SE-07).
        await this.receiving.syncClaimCustody(tx, claim.publicId, actor);
        return current();
      }
      const doneQty = qty ?? pending;
      if (doneQty.gt(pending)) {
        throw conflictError(
          'qty',
          t('errors.afterSales.receiveQtyExceeded', {
            args: { pending: pending.toFixed(3) },
          }),
        );
      }

      // Creates the picking, moves the stock and, when it completes the claim, moves it to
      // IN_CUSTODY with its audit entry (ReceivingService.syncClaimCustody).
      await this.receiving.receiveReturnInTx(
        tx,
        {
          publicId: pickingPublicId,
          warrantyClaimId: claim.publicId,
          destLocationId,
          lines: [
            {
              productId: claim.productId,
              doneQty: doneQty.toFixed(3),
              locationId: destLocationId,
              lotId: input.lotId ?? null,
              condition: 'IN_CUSTODY',
            },
          ],
        },
        actor,
      );
      return current();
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
          t('errors.afterSales.notInCustody', {
            args: { status: claim.status },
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
   * RF-03..RF-07: Resolves an evaluated claim (verifiedTechnicalCause recorded) of a CONFIRMED sale.
   * - REJECTED: IN_CUSTODY -> REJECTED; the part goes back to the customer. A claim still
   *   UNDER_REVIEW (the customer withdrew it or never handed the part in, or handed in only part of
   *   it) is rejected too, without an evaluation: whatever units did arrive go back to the customer
   *   and the claimed quantity is free to claim again (SC-01 RF-03 counts non-rejected claims only).
   * - CREDIT_NOTE / REPLACEMENT: IN_CUSTODY -> APPROVED (audited APPROVE) and, executed in the same
   *   transaction, APPROVED -> RESOLVED with resolvedAt (audited UPDATE). CREDIT_NOTE emits an
   *   Invoice NC via GC-10's CancelSaleService at the original sale's rate (RN-13); REPLACEMENT
   *   hands a new unit out of AVAILABLE stock. In both the received part goes to DAMAGED.
   * Locks the Sale and then the claim (the order of the annulment, GC-10). A repeated request with
   * the same input returns the claim: by `creditNotePublicId` for CREDIT_NOTE, by resolution type
   * and notes otherwise.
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
      const found = await this.repo.findClaimWithContext(claimPublicId, tx);
      if (!found) throw notFoundError();

      await this.repo.lockSale(tx, found.claim.saleId);
      await this.repo.lockClaim(tx, found.claim.id);
      const ctx = (await this.repo.findClaimWithContext(claimPublicId, tx))!;
      const claim = ctx.claim;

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
        // The same REJECTED / REPLACEMENT decision repeated returns the claim (F14).
        if (
          resolutionType !== 'CREDIT_NOTE' &&
          claim.resolutionType === resolutionType &&
          claim.resolutionNotes === resolutionNotes
        ) {
          return claim;
        }
        throw conflictError('status', t('errors.afterSales.alreadyResolved'));
      }

      // RF-05 (SC-01): only claims of a confirmed, not annulled sale are decided.
      if (ctx.saleStatus !== 'CONFIRMED') {
        throw conflictError(
          'claimPublicId',
          t('errors.afterSales.saleNotClaimable'),
        );
      }
      // RF-02 / RF-03: the decision rests on the verified technical cause, except the rejection of
      // a claim whose part never fully arrived (UNDER_REVIEW), which cannot be evaluated.
      const withoutCustody =
        claim.status === 'UNDER_REVIEW' && resolutionType === 'REJECTED';
      if (!withoutCustody && !claim.verifiedTechnicalCause) {
        throw conflictError(
          'verifiedTechnicalCause',
          t('errors.afterSales.notEvaluated'),
        );
      }

      const now = this.now();
      const ref: ClaimRef = {
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        userId: actor.userId,
      };

      if (resolutionType === 'REJECTED') {
        this.assertTransition(claim.status, 'REJECTED');
        // RF-05: the part is the customer's: it goes back to them.
        const returned = await this.inventory.releaseClaimUnits(
          tx,
          ref,
          'CUSTOMER',
        );

        const updated = await this.repo.updateClaim(tx, claim.id, {
          status: 'REJECTED',
          resolutionType: 'REJECTED',
          resolutionNotes,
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
              returnPicking: returned?.pickingNumber ?? null,
              withoutCustody,
            },
            reason: resolutionNotes,
          },
          tx,
        );

        return updated;
      }

      // Approval: IN_CUSTODY -> APPROVED, persisted and audited (RT-03).
      let approved = claim;
      if (claim.status === 'APPROVED') {
        if (claim.resolutionType !== resolutionType) {
          throw conflictError(
            'resolutionType',
            t('errors.afterSales.invalidTransition', {
              args: { from: claim.status, to: resolutionType },
            }),
          );
        }
      } else {
        this.assertTransition(claim.status, 'APPROVED');
        approved = await this.repo.updateClaim(tx, claim.id, {
          status: 'APPROVED',
          resolutionType,
          resolutionNotes,
          updatedAt: now,
        });
        await this.audit.record(
          actor,
          {
            action: 'APPROVE',
            entityName: 'WarrantyClaim',
            entityPublicId: approved.publicId,
            oldValues: { status: claim.status },
            newValues: {
              status: approved.status,
              resolutionType,
              resolutionNotes,
            },
            reason: resolutionNotes,
          },
          tx,
        );
      }

      // Execution: APPROVED -> RESOLVED.
      this.assertTransition(approved.status, 'RESOLVED');
      const executed = await this.execute(
        tx,
        ctx.salePublicId,
        approved,
        resolutionType,
        {
          creditNotePublicId,
          saleLineUnitPriceUsd: new Prisma.Decimal(
            ctx.unitPriceUsd.toString(),
          ),
          reason: resolutionNotes,
          actor,
          now,
          ref,
        },
      );

      const updated = await this.repo.updateClaim(tx, claim.id, {
        status: 'RESOLVED',
        resolutionNotes,
        resolvedAt: now,
        updatedAt: now,
      });

      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'WarrantyClaim',
          entityPublicId: updated.publicId,
          oldValues: { status: approved.status },
          newValues: {
            status: updated.status,
            resolutionType: updated.resolutionType,
            resolvedAt: now.toISOString(),
            ...executed,
          },
          reason: resolutionNotes,
        },
        tx,
      );

      return updated;
    }, { timeoutMs: RESOLVE_TIMEOUT_MS });
  }

  /** Runs an approved CREDIT_NOTE or REPLACEMENT; returns what it did, for the audit entry. */
  private async execute(
    tx: Tx,
    salePublicId: string,
    claim: WarrantyClaim,
    resolutionType: Exclude<WarrantyResolutionType, 'REJECTED'>,
    params: {
      creditNotePublicId: string | null;
      saleLineUnitPriceUsd: Prisma.Decimal;
      reason: string;
      actor: AuditActor;
      now: Date;
      ref: ClaimRef;
    },
  ): Promise<Record<string, string | null>> {
    const claimedQty = new Prisma.Decimal(claim.claimedQty.toString());
    const done: Record<string, string | null> = {};

    if (resolutionType === 'CREDIT_NOTE') {
      const nc = await this.cancelSale.issueWarrantyCreditNoteInTx(tx, {
        saleId: claim.saleId,
        salePublicId,
        warrantyClaimId: claim.id,
        warrantyClaimPublicId: claim.publicId,
        productId: claim.productId,
        claimedQty,
        saleLineUnitPriceUsd: params.saleLineUnitPriceUsd,
        creditNotePublicId: params.creditNotePublicId!,
        reason: params.reason,
        actor: params.actor,
        now: params.now,
      });
      done.creditNoteNumber = nc.documentNumber;
      done.creditNotePublicId = nc.publicId;
      done.totalUsd = nc.totalUsd.toString();
      done.rate = nc.rate.toString();
    } else {
      // RF-07: a new unit leaves AVAILABLE stock to the customer.
      const replacement = await this.inventory.issueReplacement(
        tx,
        params.ref,
        { productId: claim.productId, qty: claimedQty },
      );
      if (!replacement) {
        throw conflictError(
          'resolutionType',
          t('errors.afterSales.replacementStock'),
        );
      }
      done.replacementPicking = replacement.pickingNumber;
    }

    // RF-06: the part the customer handed in is the company's now and is never sold again.
    const scrapped = await this.inventory.releaseClaimUnits(
      tx,
      params.ref,
      'DAMAGED',
    );
    done.damagedPicking = scrapped?.pickingNumber ?? null;
    return done;
  }

  private assertTransition(
    from: WarrantyClaim['status'],
    to: WarrantyClaim['status'],
  ): void {
    if (!canTransition(from, to)) {
      throw conflictError(
        'status',
        t('errors.afterSales.invalidTransition', { args: { from, to } }),
      );
    }
  }
}
