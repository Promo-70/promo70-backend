import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { optionalText, requiredText } from '../common/input.js';
import { TransactionService } from '../common/transaction.js';
import '../i18n/translations.js';
import { RateService } from '../pricing/rate.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import {
  calculatePromotionalLine,
  currentDiscount,
  promotionDate,
  toVesAmount,
  validateCreatePromotion,
  validatePromotionDates,
} from './promotion.rules.js';
import type {
  ActivePromotion,
  AddPromotionLineInput,
  AdminPromotion,
  AdminPromotionLine,
  BusinessContact,
  CreatePromotionInput,
  UpdatePromotionInput,
  UpdatePromotionLineInput,
} from './promotion.types.js';

const ADMIN_PROMOTION_SELECT = {
  id: true,
  publicId: true,
  name: true,
  description: true,
  startDate: true,
  endDate: true,
  isActive: true,
  createdBy: true,
  promotionLines: {
    orderBy: { id: 'asc' as const },
    select: {
      id: true,
      publicId: true,
      productId: true,
      promotionalPriceUsd: true,
      discountPercentage: true,
      product: {
        select: {
          name: true,
          oemCode: true,
          priceUsd: true,
        },
      },
    },
  },
} as const;

@Injectable()
export class PromotionService {
  /** Clock, replaced in tests. */
  now = () => new Date();

  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly rates: RateService,
    private readonly params: SystemParameterService,
  ) {}

  /**
   * Public active promotions (isActive = true and startDate <= now <= endDate), hiding inactive or
   * unpriced products. The discount is computed against the product's current price; a line whose
   * promotional price is no longer lower is skipped instead of failing the query.
   */
  async activePromotions(
    skip?: number | null,
    take?: number | null,
  ): Promise<ActivePromotion[]> {
    const p = page(skip, take);
    const now = this.now();
    const [promotions, rate] = await Promise.all([
      this.prisma.promotion.findMany({
        where: {
          isActive: true,
          startDate: { lte: now },
          endDate: { gte: now },
        },
        orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
        skip: p.skip,
        take: p.take,
        select: {
          publicId: true,
          name: true,
          description: true,
          startDate: true,
          endDate: true,
          promotionLines: {
            where: {
              product: { isActive: true, priceUsd: { gt: 0 } },
            },
            orderBy: { id: 'asc' },
            select: {
              publicId: true,
              promotionalPriceUsd: true,
              product: {
                select: {
                  publicId: true,
                  name: true,
                  oemCode: true,
                  priceUsd: true,
                  manufacturer: { select: { name: true } },
                  category: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
      this.rates.current(),
    ]);

    return promotions.map((promo) => ({
      publicId: promo.publicId,
      name: promo.name,
      description: promo.description,
      startDate: promo.startDate,
      endDate: promo.endDate,
      lines: promo.promotionLines.flatMap((line) => {
        const currentUsd = line.product.priceUsd;
        const promoUsd = line.promotionalPriceUsd;
        const discount = currentDiscount(promoUsd, currentUsd);
        if (!discount) return [];
        return [
          {
            publicId: line.publicId,
            product: {
              publicId: line.product.publicId,
              name: line.product.name,
              oemCode: line.product.oemCode,
              manufacturerName: line.product.manufacturer.name,
              categoryName: line.product.category.name,
            },
            originalPriceUsd: currentUsd.toFixed(2),
            promotionalPriceUsd: promoUsd.toFixed(2),
            promotionalPriceVes: toVesAmount(promoUsd, rate?.rateValue),
            discountPercentage: discount.toFixed(2),
            rateValue: rate ? rate.rateValue.toString() : null,
            rateDate: rate ? rate.effectiveDate : null,
          },
        ];
      }),
    }));
  }

  /** Public business contact from SystemParameter `BUSINESS_CONTACT_INFO`; returns null when absent (RF-04). */
  async businessContact(): Promise<BusinessContact | null> {
    try {
      const info = await this.params.get('BUSINESS_CONTACT_INFO');
      return {
        phone: info.phone,
        email: info.email,
        address: info.address,
      };
    } catch (error) {
      // Only a missing parameter means "no contact published"; anything else is a real failure.
      if (isMissingParameter(error)) return null;
      throw error;
    }
  }

  async list(
    skip?: number | null,
    take?: number | null,
  ): Promise<AdminPromotion[]> {
    const p = page(skip, take);
    const rows = await this.prisma.promotion.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: p.skip,
      take: p.take,
      select: ADMIN_PROMOTION_SELECT,
    });
    return rows.map(toAdminPromotion);
  }

  async findById(id: bigint): Promise<AdminPromotion> {
    const row = await this.prisma.promotion.findUnique({
      where: { id },
      select: ADMIN_PROMOTION_SELECT,
    });
    if (!row) throw notFoundError();
    return toAdminPromotion(row);
  }

  async createPromotion(
    input: CreatePromotionInput,
    actor: AuditActor,
  ): Promise<AdminPromotion> {
    const data = validateCreatePromotion(input);
    return this.transactions.run(async (tx) => {
      const created = await tx.promotion.create({
        data: {
          name: data.name,
          description: data.description,
          startDate: data.startDate,
          endDate: data.endDate,
          isActive: data.isActive,
          createdBy: actor.userId,
        },
        select: ADMIN_PROMOTION_SELECT,
      });
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'Promotion',
          entityPublicId: created.publicId,
          newValues: {
            name: created.name,
            startDate: created.startDate,
            endDate: created.endDate,
            isActive: created.isActive,
          },
        },
        tx,
      );
      return toAdminPromotion(created);
    });
  }

  async updatePromotion(
    id: bigint,
    input: UpdatePromotionInput,
    actor: AuditActor,
  ): Promise<AdminPromotion> {
    return this.transactions.run(async (tx) => {
      const existing = await tx.promotion.findUnique({
        where: { id },
        select: ADMIN_PROMOTION_SELECT,
      });
      if (!existing) throw notFoundError();

      const name =
        input.name !== undefined
          ? requiredText('name', input.name, 150)
          : existing.name;
      const description =
        input.description !== undefined
          ? (optionalText('description', input.description, 2000) ?? null)
          : existing.description;
      const startDate =
        input.startDate != null
          ? promotionDate('startDate', input.startDate)
          : existing.startDate;
      const endDate =
        input.endDate != null
          ? promotionDate('endDate', input.endDate)
          : existing.endDate;
      const isActive = input.isActive ?? existing.isActive;
      validatePromotionDates(startDate, endDate);

      const updated = await tx.promotion.update({
        where: { id },
        data: {
          name,
          description,
          startDate,
          endDate,
          isActive,
          updatedAt: this.now(),
        },
        select: ADMIN_PROMOTION_SELECT,
      });

      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'Promotion',
          entityPublicId: updated.publicId,
          oldValues: {
            name: existing.name,
            startDate: existing.startDate,
            endDate: existing.endDate,
            isActive: existing.isActive,
          },
          newValues: {
            name: updated.name,
            startDate: updated.startDate,
            endDate: updated.endDate,
            isActive: updated.isActive,
          },
        },
        tx,
      );
      return toAdminPromotion(updated);
    });
  }

  /** Withdraws a promotion (isActive = false) without revalidating its dates, so stale ones can be withdrawn. */
  async withdrawPromotion(
    id: bigint,
    actor: AuditActor,
  ): Promise<AdminPromotion> {
    return this.transactions.run(async (tx) => {
      const existing = await tx.promotion.findUnique({
        where: { id },
        select: { id: true, isActive: true },
      });
      if (!existing) throw notFoundError();
      const updated = await tx.promotion.update({
        where: { id },
        data: { isActive: false, updatedAt: this.now() },
        select: ADMIN_PROMOTION_SELECT,
      });
      if (existing.isActive) {
        await this.audit.record(
          actor,
          {
            action: 'UPDATE',
            entityName: 'Promotion',
            entityPublicId: updated.publicId,
            oldValues: { isActive: true },
            newValues: { isActive: false },
          },
          tx,
        );
      }
      return toAdminPromotion(updated);
    });
  }

  async addPromotionLine(
    promotionId: bigint,
    input: AddPromotionLineInput,
    actor: AuditActor,
  ): Promise<AdminPromotionLine> {
    return this.transactions.run(async (tx) => {
      const promotion = await tx.promotion.findUnique({
        where: { id: promotionId },
        select: { id: true, publicId: true },
      });
      if (!promotion) throw notFoundError();

      const product = await tx.product.findFirst({
        where: { id: input.productId, isActive: true },
        select: { id: true, name: true, oemCode: true, priceUsd: true },
      });
      if (!product || product.priceUsd.lte(0)) {
        throw new GraphQLError(t('errors.promotions.inactiveProduct'), {
          extensions: {
            code: 'VAL-001',
            details: { field: 'productId', reason: 'INVALID' },
          },
        });
      }

      const duplicate = await tx.promotionLine.findFirst({
        where: { promotionId, productId: product.id },
        select: { id: true },
      });
      if (duplicate) {
        throw conflictError(
          'productId',
          t('errors.promotions.duplicateProduct'),
        );
      }

      const { promotionalPriceUsd, discountPercentage } =
        calculatePromotionalLine(input.promotionalPriceUsd, product.priceUsd);

      const line = await tx.promotionLine.create({
        data: {
          promotionId,
          productId: product.id,
          promotionalPriceUsd,
          discountPercentage,
        },
        select: {
          id: true,
          publicId: true,
          productId: true,
          promotionalPriceUsd: true,
          discountPercentage: true,
          product: { select: { name: true, oemCode: true, priceUsd: true } },
        },
      });

      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'PromotionLine',
          entityPublicId: line.publicId,
          newValues: {
            promotionId,
            productId: product.id,
            promotionalPriceUsd: promotionalPriceUsd.toFixed(2),
            discountPercentage: discountPercentage.toFixed(2),
          },
        },
        tx,
      );

      return toAdminLine(line);
    });
  }

  async updatePromotionLine(
    lineId: bigint,
    input: UpdatePromotionLineInput,
    actor: AuditActor,
  ): Promise<AdminPromotionLine> {
    return this.transactions.run(async (tx) => {
      const existing = await tx.promotionLine.findUnique({
        where: { id: lineId },
        select: {
          id: true,
          publicId: true,
          productId: true,
          promotionalPriceUsd: true,
          discountPercentage: true,
          product: {
            select: {
              isActive: true,
              name: true,
              oemCode: true,
              priceUsd: true,
            },
          },
        },
      });
      if (!existing) throw notFoundError();
      if (!existing.product.isActive || existing.product.priceUsd.lte(0)) {
        throw new GraphQLError(t('errors.promotions.inactiveProduct'), {
          extensions: {
            code: 'VAL-001',
            details: { field: 'productId', reason: 'INVALID' },
          },
        });
      }

      const { promotionalPriceUsd, discountPercentage } =
        calculatePromotionalLine(
          input.promotionalPriceUsd,
          existing.product.priceUsd,
        );

      const updated = await tx.promotionLine.update({
        where: { id: lineId },
        data: { promotionalPriceUsd, discountPercentage },
        select: {
          id: true,
          publicId: true,
          productId: true,
          promotionalPriceUsd: true,
          discountPercentage: true,
          product: { select: { name: true, oemCode: true, priceUsd: true } },
        },
      });

      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'PromotionLine',
          entityPublicId: updated.publicId,
          oldValues: {
            promotionalPriceUsd: existing.promotionalPriceUsd.toFixed(2),
            discountPercentage: existing.discountPercentage?.toFixed(2) ?? null,
          },
          newValues: {
            promotionalPriceUsd: promotionalPriceUsd.toFixed(2),
            discountPercentage: discountPercentage.toFixed(2),
          },
        },
        tx,
      );

      return toAdminLine(updated);
    });
  }

  async removePromotionLine(
    lineId: bigint,
    actor: AuditActor,
  ): Promise<boolean> {
    return this.transactions.run(async (tx) => {
      const existing = await tx.promotionLine.findUnique({
        where: { id: lineId },
        select: {
          id: true,
          publicId: true,
          promotionId: true,
          productId: true,
          promotionalPriceUsd: true,
        },
      });
      if (!existing) throw notFoundError();

      // Sale lines keep the promotion they were priced with: such a line cannot be removed.
      const used = await tx.saleLine.count({
        where: { promotionLineId: lineId },
      });
      if (used > 0) {
        throw conflictError('lineId', t('errors.promotions.lineInUse'));
      }

      await tx.promotionLine.delete({ where: { id: lineId } });
      await this.audit.record(
        actor,
        {
          action: 'DELETE',
          entityName: 'PromotionLine',
          entityPublicId: existing.publicId,
          oldValues: {
            promotionId: existing.promotionId,
            productId: existing.productId,
            promotionalPriceUsd: existing.promotionalPriceUsd.toFixed(2),
          },
        },
        tx,
      );
      return true;
    });
  }
}

type SelectedAdminPromotion = {
  id: bigint;
  publicId: string;
  name: string;
  description: string | null;
  startDate: Date;
  endDate: Date;
  isActive: boolean;
  createdBy: bigint;
  promotionLines: Array<{
    id: bigint;
    publicId: string;
    productId: bigint;
    promotionalPriceUsd: { toFixed(digits?: number): string };
    discountPercentage: { toFixed(digits?: number): string } | null;
    product: {
      name: string;
      oemCode: string;
      priceUsd: { toFixed(digits?: number): string } | null;
    };
  }>;
};

function toAdminLine(
  line: SelectedAdminPromotion['promotionLines'][number],
): AdminPromotionLine {
  return {
    id: line.id,
    publicId: line.publicId,
    productId: line.productId,
    productName: line.product.name,
    oemCode: line.product.oemCode,
    originalPriceUsd: line.product.priceUsd
      ? line.product.priceUsd.toFixed(2)
      : null,
    promotionalPriceUsd: line.promotionalPriceUsd.toFixed(2),
    discountPercentage: line.discountPercentage
      ? line.discountPercentage.toFixed(2)
      : null,
  };
}

function toAdminPromotion(row: SelectedAdminPromotion): AdminPromotion {
  return {
    id: row.id,
    publicId: row.publicId,
    name: row.name,
    description: row.description,
    startDate: row.startDate,
    endDate: row.endDate,
    isActive: row.isActive,
    createdBy: row.createdBy,
    lines: row.promotionLines.map(toAdminLine),
  };
}

/** The error SystemParameterService.get throws when the parameter row does not exist. */
function isMissingParameter(error: unknown): boolean {
  return (
    error instanceof GraphQLError &&
    error.extensions?.code === 'NOT_FOUND' &&
    (error.extensions.details as { field?: string } | undefined)?.field ===
      'key'
  );
}
