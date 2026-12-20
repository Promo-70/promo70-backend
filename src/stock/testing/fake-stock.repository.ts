import { normalizeCode } from '../code.js';
import type {
  CarRecord,
  CategoryTree,
  CompatibilityRecord,
  ProductRecord,
  RateRecord,
  StockRepository,
  VehicleFilter,
} from '../stock.repository.js';

export interface FakeCompatibility extends CompatibilityRecord {
  carId?: bigint;
  engineId?: bigint;
}

/** In-memory repository to test StockService without a database. */
export class FakeStockRepository implements StockRepository {
  products: ProductRecord[] = [];
  universalIds: bigint[] = [];
  equivalences: Array<{ productId: bigint; equivalentId: bigint }> = [];
  cars: Array<CarRecord & { brandId: bigint; modelId: bigint }> = [];
  compatibilities: FakeCompatibility[] = [];
  categories: CategoryTree[] = [];
  rate: RateRecord | null = null;
  calls: Record<string, unknown[]> = {};

  private record(name: string, arg: unknown) {
    (this.calls[name] ??= []).push(arg);
  }

  async findProductIdsByCode(code: string) {
    this.record('findProductIdsByCode', code);
    return this.products
      .filter((p) =>
        [p.oemCode, ...p.alternateCodes].some((c) => normalizeCode(c) === code),
      )
      .map((p) => p.id);
  }

  async findProducts(ids: bigint[]) {
    // Fresh copies on every call, like the database returns.
    return this.products
      .filter((p) => ids.includes(p.id))
      .map((p) => ({ ...p }));
  }

  async findEquivalences(ids: bigint[]) {
    return this.equivalences.filter((e) => ids.includes(e.productId));
  }

  async findCars(filter: VehicleFilter) {
    this.record('findCars', filter);
    return this.cars.filter(
      (c) =>
        c.brandId === filter.brandId &&
        c.modelId === filter.modelId &&
        c.yearFrom <= filter.year &&
        (c.yearTo === null || c.yearTo >= filter.year),
    );
  }

  async findCategoryTree(categoryId: bigint) {
    return this.categories.find((c) => c.id === categoryId) ?? null;
  }

  async findCompatibilities(car: CarRecord, categoryIds?: bigint[]) {
    return this.compatibilities.filter(
      (c) =>
        (c.carId === car.id || c.engineId === car.engineId) &&
        (!categoryIds || categoryIds.includes(this.categoryOf(c.productId))),
    );
  }

  async findUniversalProductIds(categoryIds?: bigint[]) {
    return this.universalIds.filter(
      (id) => !categoryIds || categoryIds.includes(this.categoryOf(id)),
    );
  }

  async findLatestRate() {
    return this.rate;
  }

  brands: Array<{ id: bigint; name: string }> = [];
  models: Array<{ id: bigint; name: string; brandId: bigint }> = [];

  async findBrands() {
    return this.brands;
  }

  async findModels(brandId: bigint) {
    return this.models
      .filter((m) => m.brandId === brandId)
      .map(({ id, name }) => ({ id, name }));
  }

  async findYearRanges(modelId: bigint) {
    return this.cars
      .filter((c) => c.modelId === modelId)
      .map(({ yearFrom, yearTo }) => ({ yearFrom, yearTo }));
  }

  private categoryOf(productId: bigint) {
    const product = this.products.find((p) => p.id === productId);
    if (!product)
      throw new Error(`Product ${productId} is not loaded in the fake`);
    return product.category.id;
  }
}

let seq = 0n;
export function product(overrides: Partial<ProductRecord> = {}): ProductRecord {
  seq += 1n;
  return {
    id: seq,
    publicId: `00000000-0000-7000-8000-${seq.toString().padStart(12, '0')}`,
    oemCode: `OEM-${seq}`,
    name: `Repuesto ${seq}`,
    description: null,
    manufacturerBrand: 'Denso',
    technicalSpecs: null,
    priceUsd: '10.00',
    qtyAvailable: '5',
    qtyReserved: '0',
    category: { id: 1n, name: 'Frenos', slug: 'frenos' },
    alternateCodes: [],
    ...overrides,
  };
}
