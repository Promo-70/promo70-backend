import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import {
  Prisma,
  type InventoryCountStatus,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { COUNT_NOTIFIER, type CountNotifier } from './count-notifier.js';
import {
  COUNTING_REPOSITORY,
  quantKey,
  type CountingRepository,
  type CountWithLines,
} from './counting.repository.js';
import {
  adjustmentReason,
  canReview,
  countDifference,
  countLines,
  countStatusAfterSubmit,
  reviewText,
  type CountLineInput,
} from './inventory.rules.js';
import { AdjustReservedError, InventoryService } from './inventory.service.js';

export interface SubmitCount {
  publicId?: string | null;
  locationId?: bigint | null;
  lines?: CountLineInput[] | null;
}

export interface ApproveAdjustment {
  publicId?: string | null;
  /** Cause found when investigating the difference. */
  cause?: string | null;
  /** COUNT_DIFF (default) or SHRINKAGE_DAMAGE. */
  reason?: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function countPublicId(raw: string | null | undefined): string {
  const publicId = raw?.trim().toLowerCase();
  if (!publicId) throw validationError('publicId', 'REQUIRED');
  if (!UUID.test(publicId)) throw validationError('publicId', 'INVALID');
  return publicId;
}

/**
 * Physical counts by location and the adjustments they produce (SE-08). The counter records what
 * is on the shelf against what the system had; a count without differences is approved as it is
 * recorded, otherwise a supervisor other than the counter approves it (stock changes through
 * InventoryService, in the same transaction) or rejects it (stock stays). Every review is audited
 * with its reason.
 */
@Injectable()
export class CountingService {
  constructor(
    @Inject(COUNTING_REPOSITORY) private readonly repo: CountingRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly inventory: InventoryService,
    @Inject(COUNT_NOTIFIER) private readonly notifier: CountNotifier,
  ) {}

  async list(
    filter: {
      status?: InventoryCountStatus | null;
      locationId?: bigint | null;
    },
    skip?: number | null,
    take?: number | null,
  ) {
    const p = page(skip, take);
    return this.repo.list(filter, p.skip, p.take);
  }

  count(filter: {
    status?: InventoryCountStatus | null;
    locationId?: bigint | null;
  }) {
    return this.repo.count(filter);
  }

  async one(publicId: string) {
    const found = UUID.test(publicId)
      ? await this.repo.findByPublicId(publicId.toLowerCase())
      : null;
    if (!found) throw notFoundError();
    return found;
  }

  /**
   * Records a count. The system quantity of each line is what the AVAILABLE quant holds at that
   * moment; repeating the call with the same publicId returns the count already recorded.
   */
  async submit(input: SubmitCount, actor: AuditActor): Promise<CountWithLines> {
    const publicId = countPublicId(input.publicId);
    const existing = await this.repo.findByPublicId(publicId);
    if (existing) return existing;
    return this.transactions
      .run((tx) => this.submitIn(tx, { ...input, publicId }, actor))
      .catch(async (error: unknown) => {
        // Two submissions with the same publicId: the loser returns the winner's count.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          const winner = await this.repo.findByPublicId(publicId);
          if (winner) return winner;
        }
        throw error;
      });
  }

  /** Records a count inside the caller's transaction (also used by the offline sync, PL-01). */
  async submitIn(
    tx: Tx,
    input: SubmitCount,
    actor: AuditActor,
  ): Promise<CountWithLines> {
    const publicId = countPublicId(input.publicId);
    if (input.locationId == null)
      throw validationError('locationId', 'REQUIRED');
    const lines = countLines(input.lines);
    const existing = await this.repo.findByPublicId(publicId, tx);
    if (existing) return existing;

    const location = await this.repo.location(input.locationId);
    if (!location?.isActive || location.locationType !== 'INTERNAL')
      throw validationError('locationId', 'INVALID');
    const active = await this.repo.activeProducts(
      lines.map((l) => l.productId),
    );
    const missing = lines.findIndex((l) => !active.has(l.productId));
    if (missing >= 0)
      throw validationError(`lines.${missing}.productId`, 'INVALID');
    const withLot = lines.flatMap((l) =>
      l.lotId == null ? [] : [{ productId: l.productId, lotId: l.lotId }],
    );
    const lots = await this.repo.lotsOf(withLot);
    const badLot = lines.findIndex(
      (l) => l.lotId != null && !lots.has(l.lotId),
    );
    if (badLot >= 0) throw validationError(`lines.${badLot}.lotId`, 'INVALID');

    const userId = actor.userId!;
    const quants = await this.repo.quants(tx, location.id, lines, false);
    const rows = lines.map((line) => {
      const system = new Prisma.Decimal(
        quants.get(quantKey(line.productId, line.lotId))?.onHand ?? 0,
      );
      return {
        productId: line.productId,
        lotId: line.lotId,
        systemQty: system.toFixed(3),
        countedQty: line.countedQty.toFixed(3),
        differenceQty: countDifference(line.countedQty, system).toFixed(3),
      };
    });
    const status = countStatusAfterSubmit(
      rows.map((r) => new Prisma.Decimal(r.differenceQty)),
    );
    const now = new Date();
    const count = await this.repo.create(tx, {
      publicId,
      warehouseId: location.warehouseId,
      locationId: location.id,
      status,
      countedBy: userId,
      countedAt: now,
      reviewedBy: status === 'APPROVED' ? userId : null,
      reviewedAt: status === 'APPROVED' ? now : null,
      investigationCause: null,
      lines: rows,
    });
    await this.audit.record(
      actor,
      {
        action: 'CREATE',
        entityName: 'StockInventoryCount',
        entityPublicId: count.publicId,
        newValues: count,
      },
      tx,
    );
    // Inside the count's transaction: the notice commits or rolls back with it, the push leaves after commit.
    if (count.status === 'PENDING_APPROVAL')
      await this.notifier.pendingApproval(
        {
          publicId: count.publicId,
          locationId: count.locationId,
          countedBy: count.countedBy,
          linesWithDifference: count.lines.filter(
            (l) => !new Prisma.Decimal(l.differenceQty).isZero(),
          ).length,
        },
        tx,
      );
    return count;
  }

  /**
   * Approves the adjustment of a count pending approval. The quants are locked and must still hold
   * what was counted against; if stock moved since, the count is stale and must be repeated.
   */
  async approve(input: ApproveAdjustment, actor: AuditActor) {
    const cause = reviewText(input.cause, 'cause');
    const reason = adjustmentReason(input.reason);
    return this.review(input.publicId, actor, async (tx, count) => {
      const quants = await this.repo.quants(
        tx,
        count.locationId,
        count.lines,
        true,
      );
      const stale = count.lines.find((line) => {
        const now =
          quants.get(quantKey(line.productId, line.lotId))?.onHand ?? '0';
        return !new Prisma.Decimal(now).equals(line.systemQty);
      });
      if (stale)
        throw conflictError(
          'publicId',
          t('errors.inventory.countStale', {
            args: { productId: stale.productId.toString() },
          }),
        );
      const costs = await this.repo.productCosts(
        tx,
        count.lines.map((l) => l.productId),
      );
      const picking = await this.inventory
        .adjust(tx, {
          locationId: count.locationId,
          warehouseId: count.warehouseId,
          pickingNumber: `AJU-${count.publicId.slice(-12).toUpperCase()}`,
          reason,
          userId: actor.userId!,
          lines: count.lines.map((l) => ({
            productId: l.productId,
            lotId: l.lotId,
            difference: new Prisma.Decimal(l.differenceQty),
            unitCostUsd: costs.get(l.productId) ?? '0',
          })),
        })
        .catch((error: unknown) => {
          if (error instanceof AdjustReservedError)
            throw conflictError(
              'publicId',
              t('errors.inventory.adjustReserved', {
                args: { productId: error.productId.toString() },
              }),
            );
          throw error;
        });
      if (picking) {
        const reasonId = picking.reasonId;
        if (reasonId != null)
          await this.repo.setLineReason(tx, count.id, reasonId);
      }
      return {
        status: 'APPROVED' as const,
        investigationCause: cause,
        audit: {
          action: 'APPROVE' as const,
          reason: cause,
          adjustmentReason: reason,
        },
      };
    });
  }

  /** Rejects the adjustment: the count is kept as REJECTED and stock does not change. */
  async reject(
    input: { publicId?: string | null; reason?: string | null },
    actor: AuditActor,
  ) {
    const reason = reviewText(input.reason, 'reason');
    return this.review(input.publicId, actor, () =>
      Promise.resolve({
        status: 'REJECTED' as const,
        investigationCause: reason,
        audit: { action: 'REJECT' as const, reason },
      }),
    );
  }

  private async review(
    rawId: string | null | undefined,
    actor: AuditActor,
    decide: (
      tx: Tx,
      count: CountWithLines,
    ) => Promise<{
      status: 'APPROVED' | 'REJECTED';
      investigationCause: string;
      audit: {
        action: 'APPROVE' | 'REJECT';
        reason: string;
        adjustmentReason?: string;
      };
    }>,
  ) {
    const publicId = rawId?.trim().toLowerCase();
    if (!publicId) throw validationError('publicId', 'REQUIRED');
    const found = UUID.test(publicId)
      ? await this.repo.findByPublicId(publicId)
      : null;
    if (!found) throw notFoundError();
    const userId = actor.userId!;
    return this.transactions.run(async (tx) => {
      await this.repo.lock(tx, found.id);
      const count = (await this.repo.findByPublicId(publicId, tx))!;
      const check = canReview(count, userId);
      if (check === 'SELF_REVIEW')
        throw conflictError('publicId', t('errors.inventory.selfReview'));
      if (check === 'NOT_PENDING')
        throw conflictError(
          'publicId',
          t('errors.inventory.countNotPending', {
            args: { status: count.status },
          }),
        );
      const decision = await decide(tx, count);
      const reviewedAt = new Date();
      await this.repo.review(tx, count.id, {
        status: decision.status,
        reviewedBy: userId,
        reviewedAt,
        investigationCause: decision.investigationCause,
      });
      const reviewed = (await this.repo.findByPublicId(publicId, tx))!;
      await this.audit.record(
        actor,
        {
          action: decision.audit.action,
          entityName: 'StockInventoryCount',
          entityPublicId: publicId,
          reason: decision.audit.reason,
          oldValues: { status: count.status },
          newValues: {
            status: reviewed.status,
            reviewedBy: userId,
            ...(decision.audit.adjustmentReason
              ? { adjustmentReason: decision.audit.adjustmentReason }
              : {}),
          },
        },
        tx,
      );
      return reviewed;
    });
  }
}
