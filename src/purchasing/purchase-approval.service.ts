import { Inject, Injectable, Logger } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
import type { Purchase } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import {
  PURCHASE_NOTIFIER,
  type PurchaseNotifier,
} from './purchase-notifier.js';
import {
  PURCHASING_REPOSITORY,
  type HistoryRow,
  type PurchasingRepository,
} from './purchasing.repository.js';
import {
  canTransition,
  exceedsApprovalLimit,
  decisionReason,
} from './purchasing.rules.js';

/** What the reviewer may do, from their permissions (computed by the resolver). */
export interface ApprovalAuthority {
  /** purchasing.order.approve.unlimited: may approve above PURCHASE_APPROVAL_LIMIT_USD */
  unlimited: boolean;
}

/**
 * Approval and rejection of purchase orders (SE-06). Only PENDING_APPROVAL orders are decided, once:
 * the update is conditional on that status, so two reviewers at the same time make one decision.
 */
@Injectable()
export class PurchaseApprovalService {
  private readonly logger = new Logger(PurchaseApprovalService.name);

  constructor(
    @Inject(PURCHASING_REPOSITORY) private readonly repo: PurchasingRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly parameters: SystemParameterService,
    @Inject(PURCHASE_NOTIFIER) private readonly notifier: PurchaseNotifier,
  ) {}

  pending(skip?: number | null, take?: number | null): Promise<Purchase[]> {
    const p = page(skip, take);
    return this.repo.list({ status: 'PENDING_APPROVAL' }, p.skip, p.take);
  }

  history(publicId: string): Promise<HistoryRow[]> {
    return this.repo.history(publicId);
  }

  async approve(
    publicId: string,
    reason: string | null | undefined,
    actor: AuditActor,
    authority: ApprovalAuthority,
  ): Promise<Purchase> {
    const text = decisionReason(reason);
    const order = await this.pendingOrder(publicId, 'APPROVED');
    if (
      !authority.unlimited &&
      exceedsApprovalLimit(
        order.totalUsd,
        await this.parameters.get('PURCHASE_APPROVAL_LIMIT_USD'),
      )
    ) {
      throw new GraphQLError(t('errors.purchasing.approvalLimit'), {
        extensions: { code: 'FORBIDDEN', field: 'totalUsd' },
      });
    }
    return this.decide(order, 'APPROVED', text, actor);
  }

  async reject(
    publicId: string,
    reason: string | null | undefined,
    actor: AuditActor,
  ): Promise<Purchase> {
    const text = decisionReason(reason);
    const order = await this.pendingOrder(publicId, 'REJECTED');
    return this.decide(order, 'REJECTED', text, actor);
  }

  private async pendingOrder(publicId: string, to: 'APPROVED' | 'REJECTED') {
    const order = await this.repo.findByPublicId(publicId);
    if (!order) throw notFoundError();
    if (!canTransition(order.status, to))
      throw conflictError('status', t('errors.purchasing.alreadyDecided'));
    return order;
  }

  private async decide(
    order: Purchase,
    status: 'APPROVED' | 'REJECTED',
    reason: string,
    actor: AuditActor,
  ) {
    const from = order.status;
    const decided = await this.transactions.run(async (tx) => {
      const updated = await this.repo.decide(tx, order.id, {
        status,
        reviewedBy: actor.userId,
        reviewReason: reason,
      });
      if (!updated)
        throw conflictError('status', t('errors.purchasing.alreadyDecided'));
      await this.audit.record(
        actor,
        {
          action: status === 'APPROVED' ? 'APPROVE' : 'REJECT',
          entityName: 'Purchase',
          entityPublicId: updated.publicId,
          oldValues: { status: from },
          newValues: {
            status: updated.status,
            reviewedBy: updated.reviewedBy,
            reviewedAt: updated.reviewedAt,
          },
          reason,
        },
        tx,
      );
      return updated;
    });
    await this.notifier
      .decided(decided)
      .catch((error: unknown) =>
        this.logger.warn(
          `Decision notification failed: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    return decided;
  }
}
