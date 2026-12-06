import { Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { conflictError, db, mustExist, notFoundError, page } from '../common/errors.js';
import { validationError } from '../common/validation-error.js';
import type { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { categoryData, isCycle } from './catalog.rules.js';
import type { ProductCategoryCreateInput, ProductCategoryFilter, ProductCategoryUpdateInput } from './catalog.types.js';

/** Deepest category tree walked when checking for cycles; real trees have 3 or 4 levels. */
const MAX_DEPTH = 50;

@Injectable()
export class ProductCategoryService {
  constructor(private readonly prisma: PrismaService) {}

  list(filter: ProductCategoryFilter = {}, skip?: number | null, take?: number | null) {
    return db(() =>
      this.prisma.productCategory.findMany({
        where: where(filter),
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        ...page(skip, take),
      }),
    );
  }

  count(filter: ProductCategoryFilter = {}) {
    return db(() => this.prisma.productCategory.count({ where: where(filter) }));
  }

  get(id: bigint) {
    return db(() => this.prisma.productCategory.findUnique({ where: { id } }));
  }

  async create(input: ProductCategoryCreateInput) {
    const parent = input.parentId == null ? null : await this.parent(input.parentId);
    const data = categoryData(input, { create: true, parentSlug: parent?.slug });
    await this.checkUnique(null, data.parentId ?? null, data.name!, data.slug!);
    return db(() => this.prisma.productCategory.create({ data: data as Prisma.ProductCategoryUncheckedCreateInput }));
  }

  async update(id: bigint, input: ProductCategoryUpdateInput) {
    const current = await this.get(id);
    if (!current) throw notFoundError();
    const data = categoryData(input, { create: false });
    if (data.parentId != null) {
      await this.parent(data.parentId);
      if (isCycle(id, await this.chain(data.parentId))) {
        throw new GraphQLError(t('errors.catalog.categoryCycle'), {
          extensions: { code: 'VAL-001', details: { field: 'parentId', reason: 'INVALID' } },
        });
      }
    }
    const parentId = data.parentId === undefined ? current.parentId : data.parentId;
    await this.checkUnique(id, parentId, data.name ?? current.name, data.slug ?? current.slug);
    return db(() => this.prisma.productCategory.update({ where: { id }, data: { ...data, updatedAt: new Date() } }));
  }

  /** Fails with FOREIGN_KEY while products or subcategories use it; its price-list rules go with it. */
  delete(id: bigint) {
    return db(() => this.prisma.productCategory.delete({ where: { id } }));
  }

  private parent(id: bigint) {
    return mustExist('parentId', this.prisma.productCategory.findUnique({ where: { id }, select: { id: true, slug: true } }));
  }

  /** The category and its ancestors up to the root. */
  private async chain(id: bigint): Promise<bigint[]> {
    const ids: bigint[] = [];
    let next: bigint | null = id;
    while (next != null && ids.length < MAX_DEPTH && !ids.includes(next)) {
      ids.push(next);
      const row: { parentId: bigint | null } | null = await this.prisma.productCategory.findUnique({
        where: { id: next },
        select: { parentId: true },
      });
      next = row?.parentId ?? null;
    }
    return ids;
  }

  private async checkUnique(id: bigint | null, parentId: bigint | null, name: string, slug: string) {
    const others = { NOT: id == null ? undefined : { id } };
    const sameSlug = await this.prisma.productCategory.findFirst({ where: { slug, ...others }, select: { id: true } });
    if (sameSlug) throw conflictError('slug', t('errors.catalog.slugTaken'));
    const sameName = await this.prisma.productCategory.findFirst({
      where: { parentId, name: { equals: name, mode: 'insensitive' }, ...others },
      select: { id: true },
    });
    if (sameName) throw conflictError('name', t('errors.catalog.nameTaken'));
  }
}

function where(filter: ProductCategoryFilter): Prisma.ProductCategoryWhereInput {
  const search = filter.search?.trim();
  if (filter.parentId != null && filter.rootsOnly) throw validationError('rootsOnly', 'INVALID');
  return {
    parentId: filter.rootsOnly ? null : (filter.parentId ?? undefined),
    isActive: filter.isActive ?? undefined,
    OR: search
      ? [{ name: { contains: search, mode: 'insensitive' } }, { slug: { contains: search, mode: 'insensitive' } }]
      : undefined,
  };
}
