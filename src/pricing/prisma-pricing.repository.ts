import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CustomerLists,
  PricedProduct,
  PricingRepository,
} from './pricing.repository.js';
import type { ListRecord, RuleRecord } from './pricing.rules.js';

const LIST = {
  id: true,
  defaultAdjustmentPct: true,
  validFrom: true,
  validTo: true,
  isActive: true,
} as const;

type ListRow = {
  id: bigint;
  defaultAdjustmentPct: { toString(): string };
  validFrom: Date | null;
  validTo: Date | null;
  isActive: boolean;
};
const toList = (row: ListRow | null): ListRecord | null =>
  row && { ...row, defaultAdjustmentPct: row.defaultAdjustmentPct.toString() };

@Injectable()
export class PrismaPricingRepository implements PricingRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findProduct(publicId: string): Promise<PricedProduct | null> {
    const row = await this.prisma.product.findFirst({
      where: { publicId, isActive: true },
      select: { id: true, priceUsd: true, categoryId: true },
    });
    return (
      row && {
        id: row.id,
        priceUsd: row.priceUsd.toString(),
        categoryId: row.categoryId,
      }
    );
  }

  async findProductById(id: bigint): Promise<PricedProduct | null> {
    const row = await this.prisma.product.findFirst({
      where: { id, isActive: true },
      select: {
        id: true,
        priceUsd: true,
        categoryId: true,
        tax: { select: { id: true, percentage: true, isActive: true } },
      },
    });
    return (
      row && {
        id: row.id,
        priceUsd: row.priceUsd.toString(),
        categoryId: row.categoryId,
        tax: row.tax?.isActive
          ? { id: row.tax.id, pct: row.tax.percentage.toString() }
          : null,
      }
    );
  }

  async findCustomerLists(userId: bigint): Promise<CustomerLists | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { partnerId: true },
    });
    return user?.partnerId ? this.findPartnerLists(user.partnerId) : null;
  }

  async findPartnerLists(partnerId: bigint): Promise<CustomerLists | null> {
    const partner = await this.prisma.partner.findUnique({
      where: { id: partnerId },
      select: { customerCategory: true, priceList: { select: LIST } },
    });
    if (!partner) return null;
    const category = partner.customerCategory;
    const [byCategory, allowed] = category
      ? await Promise.all([
          this.prisma.priceList.findUnique({
            where: { customerCategory: category },
            select: LIST,
          }),
          this.prisma.priceList.findMany({
            where: {
              priceListCustomerCategories: {
                some: { customerCategory: category },
              },
            },
            select: LIST,
            orderBy: [{ code: 'asc' }, { id: 'asc' }],
          }),
        ])
      : [null, []];
    return {
      assigned: toList(partner.priceList),
      byCategory: toList(byCategory),
      allowed: allowed.map((row) => toList(row)!),
    };
  }

  async findCategoryPath(categoryId: bigint): Promise<bigint[]> {
    const rows = await this.prisma.$queryRaw<{ id: bigint }[]>`
      WITH RECURSIVE path AS (
        SELECT id, parent_id, 0 AS depth FROM "ProductCategory" WHERE id = ${categoryId}
        UNION ALL
        SELECT c.id, c.parent_id, p.depth + 1 FROM "ProductCategory" c JOIN path p ON c.id = p.parent_id WHERE p.depth < 50
      )
      SELECT id FROM path ORDER BY depth`;
    return rows.map((r) => r.id);
  }

  async findRules(
    listId: bigint,
    productId: bigint,
    categoryIds: bigint[],
  ): Promise<RuleRecord[]> {
    const rows = await this.prisma.priceListRule.findMany({
      where: {
        priceListId: listId,
        OR: [{ productId }, { productCategoryId: { in: categoryIds } }],
      },
      select: {
        id: true,
        productId: true,
        productCategoryId: true,
        minQty: true,
        fixedPriceUsd: true,
        adjustmentPct: true,
      },
    });
    return rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      productCategoryId: r.productCategoryId,
      minQty: r.minQty.toString(),
      fixedPriceUsd: r.fixedPriceUsd?.toString() ?? null,
      adjustmentPct: r.adjustmentPct?.toString() ?? null,
    }));
  }
}
