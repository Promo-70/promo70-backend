import type { DriveType, TransmissionType } from '../generated/prisma/enums.js';

/** Data StockService needs from the database. The Prisma implementation is in prisma-stock.repository.ts. */

export interface ProductRecord {
  id: bigint;
  publicId: string;
  oemCode: string;
  name: string;
  description: string | null;
  manufacturerBrand: string;
  technicalSpecs: unknown;
  priceUsd: string;
  qtyAvailable: string;
  qtyReserved: string;
  category: { id: bigint; name: string; slug: string };
  alternateCodes: string[];
}

export interface CarRecord {
  id: bigint;
  engineId: bigint;
  yearFrom: number;
  yearTo: number | null;
  transmission: TransmissionType | null;
  driveType: DriveType | null;
  versionTrim: string | null;
  engine: { code: string; displacementL: string; fuelType: string };
}

export interface CompatibilityRecord {
  productId: bigint;
  level: 'VEHICLE' | 'ENGINE';
  determinantValue: string | null;
  source: { title: string; version: string };
}

export interface CategoryTree {
  id: bigint;
  name: string;
  determinantVariableName: string | null;
  /** The category and all its active subcategories */
  ids: bigint[];
}

export interface RateRecord {
  value: string;
  effectiveDate: Date;
}

export interface VehicleFilter {
  brandId: bigint;
  modelId: bigint;
  year: number;
}

export interface StockRepository {
  /** Active products whose normalized OEM or alternate code equals `code` (already normalized). */
  findProductIdsByCode(code: string): Promise<bigint[]>;
  /** Active products with their category and alternate codes. */
  findProducts(ids: bigint[]): Promise<ProductRecord[]>;
  /** Equivalences of the given products, both ways when the equivalence is bidirectional. */
  findEquivalences(
    ids: bigint[],
  ): Promise<Array<{ productId: bigint; equivalentId: bigint }>>;
  /** Active cars of the brand and model whose year range includes `year`. */
  findCars(filter: VehicleFilter): Promise<CarRecord[]>;
  findCategoryTree(categoryId: bigint): Promise<CategoryTree | null>;
  /** Compatibilities with the car (car_id) or its engine (engine_id), optionally by categories. */
  findCompatibilities(
    car: CarRecord,
    categoryIds?: bigint[],
  ): Promise<CompatibilityRecord[]>;
  /** Active products marked UNIVERSAL, optionally by categories. */
  findUniversalProductIds(categoryIds?: bigint[]): Promise<bigint[]>;
  /** Current USD to VES rate (the latest effective date that is not in the future). */
  findLatestRate(): Promise<RateRecord | null>;

  // Vehicle search selectors
  /** Active brands with at least one active car, by name. */
  findBrands(): Promise<NamedRecord[]>;
  /** Active models of the brand with at least one active car, by name. */
  findModels(brandId: bigint): Promise<NamedRecord[]>;
  /** Year ranges of the model's active cars. */
  findYearRanges(
    modelId: bigint,
  ): Promise<Array<{ yearFrom: number; yearTo: number | null }>>;
}

export interface NamedRecord {
  id: bigint;
  name: string;
}

export const STOCK_REPOSITORY = Symbol('STOCK_REPOSITORY');
