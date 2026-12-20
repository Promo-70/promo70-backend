import { Injectable } from '@nestjs/common';
import { RateService } from '../pricing/rate.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CarRecord,
  CategoryTree,
  CompatibilityRecord,
  NamedRecord,
  ProductRecord,
  RateRecord,
  StockRepository,
  VehicleFilter,
} from './stock.repository.js';

@Injectable()
export class PrismaStockRepository implements StockRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rates: RateService,
  ) {}

  async findProductIdsByCode(code: string): Promise<bigint[]> {
    // Same normalization as normalizeCode(): uppercase, no spaces or hyphens.
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      SELECT DISTINCT p.id
      FROM "Product" p
      LEFT JOIN "ProductAlternateCode" a ON a.product_id = p.id
      WHERE p.is_active
        AND (regexp_replace(upper(p.oem_code), '[[:space:]-]+', '', 'g') = ${code}
          OR regexp_replace(upper(a.alternate_code), '[[:space:]-]+', '', 'g') = ${code})
      ORDER BY p.id`;
    return rows.map((r) => r.id);
  }

  async findProducts(ids: bigint[]): Promise<ProductRecord[]> {
    if (ids.length === 0) return [];
    const products = await this.prisma.product.findMany({
      where: { id: { in: ids }, isActive: true },
      select: {
        id: true,
        publicId: true,
        oemCode: true,
        name: true,
        description: true,
        manufacturer: { select: { name: true } },
        technicalSpecs: true,
        priceUsd: true,
        qtyAvailable: true,
        qtyReserved: true,
        category: { select: { id: true, name: true, slug: true } },
        productAlternateCodes: {
          select: { alternateCode: true },
          orderBy: { id: 'asc' },
        },
      },
    });
    return products.map(
      ({
        productAlternateCodes,
        priceUsd,
        qtyAvailable,
        qtyReserved,
        manufacturer,
        ...p
      }) => ({
        manufacturerBrand: manufacturer.name,
        ...p,
        priceUsd: priceUsd.toString(),
        qtyAvailable: qtyAvailable.toString(),
        qtyReserved: qtyReserved.toString(),
        alternateCodes: productAlternateCodes.map((a) => a.alternateCode),
      }),
    );
  }

  async findEquivalences(ids: bigint[]) {
    const rows = await this.prisma.productEquivalence.findMany({
      where: {
        OR: [
          { productId: { in: ids } },
          { equivalentProductId: { in: ids }, isBidirectional: true },
        ],
      },
      select: {
        productId: true,
        equivalentProductId: true,
        isBidirectional: true,
      },
      orderBy: { id: 'asc' },
    });
    const pairs: Array<{ productId: bigint; equivalentId: bigint }> = [];
    for (const r of rows) {
      if (ids.includes(r.productId))
        pairs.push({
          productId: r.productId,
          equivalentId: r.equivalentProductId,
        });
      if (r.isBidirectional && ids.includes(r.equivalentProductId)) {
        pairs.push({
          productId: r.equivalentProductId,
          equivalentId: r.productId,
        });
      }
    }
    return pairs;
  }

  async findCars({
    brandId,
    modelId,
    year,
  }: VehicleFilter): Promise<CarRecord[]> {
    const cars = await this.prisma.car.findMany({
      where: {
        isActive: true,
        carModelId: modelId,
        carModel: { carBrandId: brandId, isActive: true },
        yearFrom: { lte: year },
        OR: [{ yearTo: null }, { yearTo: { gte: year } }],
      },
      select: {
        id: true,
        engineId: true,
        yearFrom: true,
        yearTo: true,
        transmission: true,
        driveType: true,
        versionTrim: true,
        engine: { select: { code: true, displacementL: true, fuelType: true } },
      },
      orderBy: [
        { engine: { displacementL: 'asc' } },
        { engine: { code: 'asc' } },
        { id: 'asc' },
      ],
    });
    return cars.map((c) => ({
      ...c,
      engine: { ...c.engine, displacementL: c.engine.displacementL.toFixed(1) },
    }));
  }

  async findCategoryTree(categoryId: bigint): Promise<CategoryTree | null> {
    const category = await this.prisma.productCategory.findFirst({
      where: { id: categoryId, isActive: true },
      select: { id: true, name: true, determinantVariableName: true },
    });
    if (!category) return null;
    const rows = await this.prisma.$queryRaw<Array<{ id: bigint }>>`
      WITH RECURSIVE tree AS (
        SELECT id FROM "ProductCategory" WHERE id = ${categoryId}
        UNION
        SELECT c.id FROM "ProductCategory" c JOIN tree t ON c.parent_id = t.id WHERE c.is_active
      )
      SELECT id FROM tree`;
    return { ...category, ids: rows.map((r) => r.id) };
  }

  async findCompatibilities(
    car: CarRecord,
    categoryIds?: bigint[],
  ): Promise<CompatibilityRecord[]> {
    const rows = await this.prisma.productCompatibility.findMany({
      where: {
        OR: [{ carId: car.id }, { engineId: car.engineId }],
        product: {
          isActive: true,
          ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
        },
      },
      select: {
        productId: true,
        carId: true,
        determinantVariableValue: true,
        technicalSource: { select: { title: true, version: true } },
        product: { select: { name: true } },
      },
      orderBy: [{ product: { name: 'asc' } }, { id: 'asc' }],
    });
    return rows.map((r) => ({
      productId: r.productId,
      level: r.carId != null ? 'VEHICLE' : 'ENGINE',
      determinantValue: r.determinantVariableValue,
      source: r.technicalSource,
    }));
  }

  async findUniversalProductIds(categoryIds?: bigint[]): Promise<bigint[]> {
    const rows = await this.prisma.product.findMany({
      where: {
        isActive: true,
        fitmentType: 'UNIVERSAL',
        ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
      },
      select: { id: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) => r.id);
  }

  /** The rate in force comes from RateService (GC-01), the single place that reads `Rate`. */
  async findLatestRate(): Promise<RateRecord | null> {
    const rate = await this.rates.current();
    return rate
      ? { value: rate.rateValue.toString(), effectiveDate: rate.effectiveDate }
      : null;
  }

  findBrands(): Promise<NamedRecord[]> {
    return this.prisma.carBrand.findMany({
      where: {
        isActive: true,
        carModels: {
          some: { isActive: true, cars: { some: { isActive: true } } },
        },
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  findModels(brandId: bigint): Promise<NamedRecord[]> {
    return this.prisma.carModel.findMany({
      where: {
        carBrandId: brandId,
        isActive: true,
        cars: { some: { isActive: true } },
      },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  findYearRanges(modelId: bigint) {
    return this.prisma.car.findMany({
      where: { carModelId: modelId, isActive: true },
      select: { yearFrom: true, yearTo: true },
    });
  }
}
