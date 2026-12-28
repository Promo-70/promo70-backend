import { Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { conflictError, db, mustExist, notFoundError, page } from '../common/errors.js';
import { present } from '../common/input.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { CustomerCategory } from '../graphql/generated/enums.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { minQty, priceListData, rulePrice, ruleTarget, validity } from './price-list.rules.js';
import type {
  PriceListCreateInput,
  PriceListFilter,
  PriceListRuleCreateInput,
  PriceListRuleFilter,
  PriceListRuleUpdateInput,
  PriceListUpdateInput,
} from './price-list.types.js';

/** Price lists in USD and their exceptions by product or category (v2.4). */
@Injectable()
export class PriceListService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- lists ----------

  list(filter: PriceListFilter = {}, skip?: number | null, take?: number | null) {
    return db(() =>
      this.prisma.priceList.findMany({ where: listWhere(filter), orderBy: [{ code: 'asc' }, { id: 'asc' }], ...page(skip, take) }),
    );
  }

  count(filter: PriceListFilter = {}) {
    return db(() => this.prisma.priceList.count({ where: listWhere(filter) }));
  }

  get(id: bigint) {
    return db(() => this.prisma.priceList.findUnique({ where: { id } }));
  }

  async create(input: PriceListCreateInput, author: bigint) {
    const data = priceListData(input, true);
    validity(data.validFrom ?? null, data.validTo ?? null);
    await this.checkUnique(null, data.code, data.customerCategory);
    const categories = allowedCategories(input.allowedCustomerCategories);
    const allowed = categories?.length
      ? { priceListCustomerCategories: { create: categories.map((customerCategory) => ({ customerCategory })) } }
      : {};
    return db(() =>
      this.prisma.priceList.create({
        data: { ...data, createdBy: author, ...allowed } as Prisma.PriceListUncheckedCreateInput,
      }),
    );
  }

  async update(id: bigint, input: PriceListUpdateInput) {
    const current = await this.get(id);
    if (!current) throw notFoundError();
    const data = priceListData(input, false);
    validity(
      data.validFrom === undefined ? current.validFrom : data.validFrom,
      data.validTo === undefined ? current.validTo : data.validTo,
    );
    await this.checkUnique(id, data.code, data.customerCategory);
    const categories = allowedCategories(input.allowedCustomerCategories);
    const allowed =
      categories === undefined
        ? {}
        : {
            priceListCustomerCategories: {
              deleteMany: {},
              create: categories.map((customerCategory) => ({ customerCategory })),
            },
          };
    return db(() => this.prisma.priceList.update({ where: { id }, data: { ...data, updatedAt: new Date(), ...allowed } }));
  }

  /** Customer categories the list is allowed for (PriceListCustomerCategory), in enum order. */
  async allowedCustomerCategories(priceListId: bigint): Promise<CustomerCategory[]> {
    const rows = await db(() =>
      this.prisma.priceListCustomerCategory.findMany({
        where: { priceListId },
        select: { customerCategory: true },
        orderBy: { customerCategory: 'asc' },
      }),
    );
    return rows.map((r) => r.customerCategory as CustomerCategory);
  }

  /** Lists by id, in the order of the ids. */
  async byIds(ids: bigint[]) {
    if (!ids.length) return [];
    const rows = await db(() => this.prisma.priceList.findMany({ where: { id: { in: ids } } }));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return ids.flatMap((id) => byId.get(id) ?? []);
  }

  /** Deletes the list and its rules. Fails with FOREIGN_KEY while customers or sales point to it: deactivate it instead. */
  delete(id: bigint) {
    return db(() => this.prisma.priceList.delete({ where: { id } }));
  }

  // ---------- rules ----------

  rules(priceListId: bigint, filter: PriceListRuleFilter = {}, skip?: number | null, take?: number | null) {
    return db(() =>
      this.prisma.priceListRule.findMany({
        where: { priceListId, productId: filter.productId ?? undefined, productCategoryId: filter.productCategoryId ?? undefined },
        orderBy: [{ productId: 'asc' }, { productCategoryId: 'asc' }, { minQty: 'asc' }, { id: 'asc' }],
        ...page(skip, take),
      }),
    );
  }

  getRule(id: bigint) {
    return db(() => this.prisma.priceListRule.findUnique({ where: { id } }));
  }

  async createRule(input: PriceListRuleCreateInput, author: bigint) {
    const priceListId = present('priceListId', input.priceListId, true)!;
    await mustExist('priceListId', this.prisma.priceList.findUnique({ where: { id: priceListId }, select: { id: true } }));
    const target = ruleTarget(input.productId, input.productCategoryId);
    if (target.productId != null) {
      await mustExist('productId', this.prisma.product.findUnique({ where: { id: target.productId }, select: { id: true } }));
    } else {
      await mustExist(
        'productCategoryId',
        this.prisma.productCategory.findUnique({ where: { id: target.productCategoryId! }, select: { id: true } }),
      );
    }
    const price = rulePrice(input, true);
    const qty = minQty(input.minQty, true)!;
    await this.checkRule(null, priceListId, target, qty);
    return db(() =>
      this.prisma.priceListRule.create({ data: { priceListId, ...target, ...price, minQty: qty, createdBy: author } }),
    );
  }

  async updateRule(id: bigint, input: PriceListRuleUpdateInput) {
    const current = await this.getRule(id);
    if (!current) throw notFoundError();
    const price = rulePrice(input, false);
    const qty = minQty(input.minQty, false);
    if (qty !== undefined) {
      await this.checkRule(id, current.priceListId, { productId: current.productId, productCategoryId: current.productCategoryId }, qty);
    }
    return db(() =>
      this.prisma.priceListRule.update({ where: { id }, data: { ...price, minQty: qty, updatedAt: new Date() } }),
    );
  }

  deleteRule(id: bigint) {
    return db(() => this.prisma.priceListRule.delete({ where: { id } }));
  }

  // ---------- checks ----------

  private async checkUnique(id: bigint | null, code: string | undefined, customerCategory: unknown) {
    const others = id == null ? undefined : { id };
    if (code !== undefined) {
      const taken = await this.prisma.priceList.findFirst({ where: { code: { equals: code, mode: 'insensitive' }, NOT: others }, select: { id: true } });
      if (taken) throw conflictError('code', t('errors.priceList.codeTaken'));
    }
    if (customerCategory) {
      const taken = await this.prisma.priceList.findFirst({
        where: { customerCategory: customerCategory as Prisma.PriceListWhereInput['customerCategory'], NOT: others },
        select: { id: true },
      });
      if (taken) throw conflictError('customerCategory', t('errors.priceList.customerCategoryTaken'));
    }
  }

  private async checkRule(
    id: bigint | null,
    priceListId: bigint,
    target: { productId: bigint | null; productCategoryId: bigint | null },
    qty: string,
  ) {
    const taken = await this.prisma.priceListRule.findFirst({
      where: { priceListId, ...target, minQty: qty, NOT: id == null ? undefined : { id } },
      select: { id: true },
    });
    if (taken) throw conflictError('minQty', t('errors.priceList.ruleExists'));
  }
}

/** The categories sent, without repeats: undefined = leave as they are, null or [] = none. */
export function allowedCategories(value: CustomerCategory[] | null | undefined): CustomerCategory[] | undefined {
  if (value === undefined) return undefined;
  return [...new Set(value ?? [])];
}

function listWhere(filter: PriceListFilter): Prisma.PriceListWhereInput {
  const search = filter.search?.trim();
  const contains = { contains: search, mode: 'insensitive' } as const;
  return {
    isActive: filter.isActive ?? undefined,
    customerCategory: filter.customerCategory ?? undefined,
    OR: search ? [{ code: contains }, { name: contains }] : undefined,
  };
}
