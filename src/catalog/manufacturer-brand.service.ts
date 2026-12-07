import { Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { conflictError, db, notFoundError, page } from '../common/errors.js';
import type { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { manufacturerBrandData } from './catalog.rules.js';
import type { ManufacturerBrandCreateInput, ManufacturerBrandFilter, ManufacturerBrandUpdateInput } from './catalog.types.js';

@Injectable()
export class ManufacturerBrandService {
  constructor(private readonly prisma: PrismaService) {}

  list(filter: ManufacturerBrandFilter = {}, skip?: number | null, take?: number | null) {
    return db(() =>
      this.prisma.manufacturerBrand.findMany({
        where: where(filter),
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...page(skip, take),
      }),
    );
  }

  count(filter: ManufacturerBrandFilter = {}) {
    return db(() => this.prisma.manufacturerBrand.count({ where: where(filter) }));
  }

  get(id: bigint) {
    return db(() => this.prisma.manufacturerBrand.findUnique({ where: { id } }));
  }

  async create(input: ManufacturerBrandCreateInput) {
    const data = manufacturerBrandData(input, true);
    await this.checkUnique(null, data.name!);
    return db(() => this.prisma.manufacturerBrand.create({ data: data as Prisma.ManufacturerBrandUncheckedCreateInput }));
  }

  async update(id: bigint, input: ManufacturerBrandUpdateInput) {
    const current = await this.get(id);
    if (!current) throw notFoundError();
    const data = manufacturerBrandData(input, false);
    if (data.name !== undefined) await this.checkUnique(id, data.name);
    return db(() => this.prisma.manufacturerBrand.update({ where: { id }, data: { ...data, updatedAt: new Date() } }));
  }

  /** Fails with FOREIGN_KEY while products reference it; deactivate it instead. */
  delete(id: bigint) {
    return db(() => this.prisma.manufacturerBrand.delete({ where: { id } }));
  }

  private async checkUnique(id: bigint | null, name: string) {
    const taken = await this.prisma.manufacturerBrand.findFirst({
      where: { name: { equals: name, mode: 'insensitive' }, NOT: id == null ? undefined : { id } },
      select: { id: true },
    });
    if (taken) throw conflictError('name', t('errors.catalog.brandNameTaken'));
  }
}

function where(filter: ManufacturerBrandFilter): Prisma.ManufacturerBrandWhereInput {
  const search = filter.search?.trim();
  return {
    isActive: filter.isActive ?? undefined,
    name: search ? { contains: search, mode: 'insensitive' } : undefined,
  };
}
