import { Inject, Injectable, Logger } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { notFoundError, page } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import type { Purchase, PurchaseStatus } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { RateService } from '../pricing/rate.service.js';
import {
  PURCHASE_NOTIFIER,
  type PurchaseNotifier,
} from './purchase-notifier.js';
import {
  PURCHASING_REPOSITORY,
  type PurchasingRepository,
} from './purchasing.repository.js';
import {
  type OrderLineInput,
  orderLines,
  orderNumber,
  orderTotal,
  suggestedQty,
  supplierTerms,
} from './purchasing.rules.js';

export interface IssuePurchaseOrder {
  publicId?: string | null;
  supplierId?: bigint | null;
  currencyId?: bigint | null;
  justification?: string | null;
  lines?: OrderLineInput[] | null;
}

export interface RepositionSuggestion {
  productId: string;
  productName: string;
  internalSku: string;
  warehouseId: bigint;
  preferredSupplierId: bigint | null;
  available: string;
  pending: string;
  minQty: string;
  maxQty: string;
  rotationIndex: string | null;
  suggestedQty: string;
}

const SUPPLIER_TYPES = new Set(['SUPPLIER', 'BOTH']);

/**
 * Reposition suggestions, suppliers and purchase orders (SE-05). Issuing an order never moves
 * stock: the order waits for approval (SE-06) and stock changes on receipt (SE-07).
 */
@Injectable()
export class PurchasingService {
  private readonly logger = new Logger(PurchasingService.name);

  constructor(
    @Inject(PURCHASING_REPOSITORY) private readonly repo: PurchasingRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly rates: RateService,
    @Inject(PURCHASE_NOTIFIER) private readonly notifier: PurchaseNotifier,
  ) {}

  /** Parts below their reorder point, with stock, pending orders, rotation and the quantity to order. */
  async suggestions(
    warehouseId?: bigint | null,
    skip?: number | null,
    take?: number | null,
  ): Promise<RepositionSuggestion[]> {
    const p = page(skip, take);
    const rules = await this.repo.findRules(warehouseId ?? null);
    const result: RepositionSuggestion[] = [];
    for (const rule of rules) {
      const qty = suggestedQty({ ...rule, isActive: true });
      if (!qty) continue;
      result.push({
        productId: rule.productPublicId,
        productName: rule.productName,
        internalSku: rule.internalSku,
        warehouseId: rule.warehouseId,
        preferredSupplierId: rule.preferredSupplierId,
        available: rule.available,
        pending: rule.pending,
        minQty: rule.minQty,
        maxQty: rule.maxQty,
        rotationIndex: rule.rotationIndex,
        suggestedQty: qty.toString(),
      });
    }
    return result.slice(p.skip, p.skip + p.take);
  }

  /** Issues an order waiting for approval. The same publicId returns the order already created. */
  async issue(input: IssuePurchaseOrder, actor: AuditActor): Promise<Purchase> {
    if (input.supplierId == null)
      throw validationError('supplierId', 'REQUIRED');
    if (input.currencyId == null)
      throw validationError('currencyId', 'REQUIRED');
    const lines = orderLines(input.lines);
    const justification = input.justification?.trim() || null;
    if (justification && justification.length > 2000)
      throw validationError('justification', 'INVALID');
    const supplierId = input.supplierId;
    const currencyId = input.currencyId;

    const supplier = await this.repo.findSupplier(supplierId);
    if (
      !supplier ||
      !supplier.isActive ||
      !SUPPLIER_TYPES.has(supplier.partnerType)
    ) {
      throw new GraphQLError(t('errors.purchasing.supplierNotActive'), {
        extensions: {
          code: 'VAL-001',
          details: { field: 'supplierId', reason: 'INVALID' },
        },
      });
    }
    const active = new Set(
      await this.repo.findActiveProductIds(lines.map((l) => l.productId)),
    );
    if (lines.some((l) => !active.has(l.productId)))
      throw validationError('productId', 'INVALID');
    const currency = await this.repo.findCurrency(currencyId);
    if (!currency) throw validationError('currencyId', 'INVALID');
    let rateId: bigint | null = null;
    let exchangeRateValue = '1';
    if (currency.code !== 'USD') {
      const rate = await this.rates.current();
      if (!rate)
        throw new GraphQLError(t('errors.purchasing.rateMissing'), {
          extensions: {
            code: 'VAL-001',
            details: { field: 'currencyId', reason: 'INVALID' },
          },
        });
      rateId = rate.id;
      exchangeRateValue = rate.rateValue.toString();
    }
    const total = orderTotal(lines).toFixed(2);

    let created = false;
    const purchase = await this.transactions.run(async (tx) => {
      const create = async () => {
        const order = await this.repo.create(tx, {
          publicId: input.publicId ?? undefined,
          orderNumber: orderNumber(await this.repo.nextOrderSequence(tx)),
          supplierId,
          currencyId,
          rateId,
          exchangeRateValue,
          justification,
          subtotalUsd: total,
          totalUsd: total,
          createdBy: actor.userId,
          lines: lines.map((l) => ({
            productId: l.productId,
            orderedQty: l.orderedQty.toFixed(3),
            unitCostUsd: l.unitCostUsd.toFixed(2),
            subtotalUsd: l.subtotalUsd.toFixed(2),
          })),
        });
        await this.audit.record(
          actor,
          {
            action: 'CREATE',
            entityName: 'Purchase',
            entityPublicId: order.publicId,
            newValues: { ...order, lines },
          },
          tx,
        );
        created = true;
        return order;
      };
      if (!input.publicId) return create();
      return idempotent(input.publicId, {
        find: () => this.repo.findByPublicId(input.publicId!, tx),
        create,
        same: (existing) =>
          existing.supplierId === supplierId &&
          existing.currencyId === currencyId &&
          existing.totalUsd.toFixed(2) === total &&
          (!('lineCount' in existing) || existing.lineCount === lines.length),
      });
    });
    if (created) {
      await this.notifier
        .approvalPending(purchase)
        .catch((error: unknown) =>
          this.logger.warn(
            `Approval notification failed: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
    }
    return purchase;
  }

  list(
    filter: { status?: PurchaseStatus | null; supplierId?: bigint | null },
    skip?: number | null,
    take?: number | null,
  ) {
    const p = page(skip, take);
    return this.repo.list(filter, p.skip, p.take);
  }

  async find(publicId: string): Promise<Purchase> {
    const order = await this.repo.findByPublicId(publicId);
    if (!order) throw notFoundError();
    return order;
  }

  suppliers(skip?: number | null, take?: number | null) {
    const p = page(skip, take);
    return this.repo.listSuppliers(p.skip, p.take);
  }

  /** Changes the lead time and conditions of a supplier, audited. */
  async updateSupplierTerms(
    input: {
      supplierId?: bigint | null;
      leadTimeDays?: number | null;
      conditions?: string | null;
    },
    actor: AuditActor,
  ) {
    if (input.supplierId == null)
      throw validationError('supplierId', 'REQUIRED');
    const data = supplierTerms(input);
    const supplier = await this.repo.findSupplier(input.supplierId);
    if (!supplier || !SUPPLIER_TYPES.has(supplier.partnerType))
      throw notFoundError();
    const supplierId = input.supplierId;
    return this.transactions.run(async (tx) => {
      const { before, after, publicId } = await this.repo.updateSupplierTerms(
        tx,
        supplierId,
        data,
      );
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'Partner',
          entityPublicId: publicId,
          oldValues: before,
          newValues: after,
        },
        tx,
      );
      return after;
    });
  }
}
