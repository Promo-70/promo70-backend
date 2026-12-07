import { Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { conflictError, db, mustExist, notFoundError, page } from '../common/errors.js';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { productData } from './catalog.rules.js';
import type { ProductCreateInput, ProductFilter, ProductUpdateInput } from './catalog.types.js';

@Injectable()
export class ProductService {
  constructor(private readonly prisma: PrismaService) {}

  list(filter: ProductFilter = {}, skip?: number | null, take?: number | null) {
    return db(() =>
      this.prisma.product.findMany({ where: where(filter), orderBy: [{ name: 'asc' }, { id: 'asc' }], ...page(skip, take) }),
    );
  }

  count(filter: ProductFilter = {}) {
    return db(() => this.prisma.product.count({ where: where(filter) }));
  }

  get(id: bigint) {
    return db(() => this.prisma.product.findUnique({ where: { id } }));
  }

  async create(input: ProductCreateInput) {
    const data = productData(input, true);
    await this.checkReferences(data);
    await this.checkSku(null, data.internalSku!);
    return db(() =>
      this.prisma.product.create({ data: toPrisma(data) as Prisma.ProductUncheckedCreateInput }),
    );
  }

  async update(id: bigint, input: ProductUpdateInput) {
    const current = await this.get(id);
    if (!current) throw notFoundError();
    const data = productData(input, false);
    await this.checkReferences(data);
    if (data.internalSku) await this.checkSku(id, data.internalSku);
    if (data.fitmentType === 'UNIVERSAL' && current.fitmentType !== 'UNIVERSAL') {
      const compatibilities = await this.prisma.productCompatibility.count({ where: { productId: id } });
      if (compatibilities > 0) throw conflictError('fitmentType', t('errors.catalog.universalWithCompatibilities'));
    }
    return db(() => this.prisma.product.update({ where: { id }, data: { ...toPrisma(data), updatedAt: new Date() } }));
  }

  /** Fails with FOREIGN_KEY once the product has stock, sales or other history: deactivate it instead. */
  delete(id: bigint) {
    return db(() => this.prisma.product.delete({ where: { id } }));
  }

  private async checkReferences(data: ReturnType<typeof productData>) {
    const id = { select: { id: true } } as const;
    if (data.categoryId != null) {
      await mustExist('categoryId', this.prisma.productCategory.findUnique({ where: { id: data.categoryId }, ...id }));
    }
    if (data.unitMeasureId != null) {
      await mustExist('unitMeasureId', this.prisma.unitMeasure.findUnique({ where: { id: data.unitMeasureId }, ...id }));
    }
    if (data.taxId != null) {
      await mustExist('taxId', this.prisma.tax.findUnique({ where: { id: data.taxId }, ...id }));
    }
    if (data.manufacturerBrandId != null) {
      await mustExist('manufacturerBrandId', this.prisma.manufacturerBrand.findUnique({ where: { id: data.manufacturerBrandId }, ...id }));
    }
  }

  private async checkSku(id: bigint | null, internalSku: string) {
    const taken = await this.prisma.product.findFirst({
      where: { internalSku: { equals: internalSku, mode: 'insensitive' }, NOT: id == null ? undefined : { id } },
      select: { id: true },
    });
    if (taken) throw conflictError('internalSku', t('errors.catalog.codeTaken'));
  }
}

/** JSON null must be sent to Prisma as DbNull. */
function toPrisma(data: ReturnType<typeof productData>) {
  const { technicalSpecs, ...rest } = data;
  if (technicalSpecs === undefined) return rest;
  return { ...rest, technicalSpecs: technicalSpecs === null ? Prisma.DbNull : (technicalSpecs as Prisma.InputJsonObject) };
}

function where(filter: ProductFilter): Prisma.ProductWhereInput {
  const search = filter.search?.trim();
  const contains = { contains: search, mode: 'insensitive' } as const;
  return {
    categoryId: filter.categoryId ?? undefined,
    manufacturerBrandId: filter.manufacturerBrandId ?? undefined,
    isActive: filter.isActive ?? undefined,
    fitmentType: filter.fitmentType ?? undefined,
    OR: search
      ? [{ name: contains }, { oemCode: contains }, { internalSku: contains }, { manufacturerBrand: { name: contains } }]
      : undefined,
  };
}
