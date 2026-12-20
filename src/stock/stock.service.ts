import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { Prisma } from '../generated/prisma/client.js';
import { type Quote, toQuote } from '../pricing/pricing.rules.js';
import type { DriveType, TransmissionType } from '../generated/prisma/enums.js';
import { validationError } from '../common/validation-error.js';
import '../i18n/translations.js';
import { normalizeCode } from './code.js';
import {
  type CarRecord,
  type ProductRecord,
  type RateRecord,
  STOCK_REPOSITORY,
  type StockRepository,
} from './stock.repository.js';
import { vehicleYears } from './vehicle-years.js';

export interface SearchMessage {
  code: string;
  text: string;
}

/** Empty state (search.empty), translated for the request locale. */
const emptyMessage = (): SearchMessage => ({
  code: 'search.empty',
  text: t('search.empty'),
});

export type Availability = 'AVAILABLE' | 'OUT_OF_STOCK';

/** Price in both currencies, from the single conversion in src/pricing (GC-02). */
export type PublicPrice = Quote;

export interface PublicProductSummary {
  id: string;
  oemCode: string;
  name: string;
  manufacturerBrand: string;
  availability: Availability;
  price: PublicPrice;
}

export interface PublicCompatibility {
  level: 'VEHICLE' | 'ENGINE' | 'UNIVERSAL';
  determinantValue: string | null;
  sources: Array<{ title: string; version: string }>;
}

export interface PublicProduct extends PublicProductSummary {
  description: string | null;
  category: { name: string; slug: string };
  alternateCodes: string[];
  technicalSpecs: unknown;
  equivalents: PublicProductSummary[];
  compatibility: PublicCompatibility | null;
}

export interface ProductSearchResult {
  total: number;
  items: PublicProduct[];
  emptyMessage: SearchMessage | null;
}

export interface VehicleSearchInput {
  brandId?: bigint | null;
  modelId?: bigint | null;
  year?: number | null;
  /** Engine variant (Car.id) picked after the service asked for it */
  carId?: bigint | null;
  /** Part category; includes its subcategories */
  categoryId?: bigint | null;
  /** Value of the category's determinant technical variable (RN-01) */
  determinantValue?: string | null;
}

export interface VariantOption {
  value: string;
  label: string;
}

/** The service needs one more value before confirming candidates (SE-01 AC2, RN-01). */
export interface VariantRequired {
  __typename: 'VariantRequired';
  kind: 'VEHICLE' | 'TECHNICAL';
  /** VehicleSearchInput field to send with one of the options */
  field: 'carId' | 'determinantValue';
  variable: string;
  options: VariantOption[];
}

export type VehicleSearchResult =
  | ({ __typename: 'ProductSearchResult' } & ProductSearchResult)
  | VariantRequired;

const MIN_YEAR = 1900;

@Injectable()
export class StockService {
  constructor(
    @Inject(STOCK_REPOSITORY) private readonly repo: StockRepository,
  ) {}

  async searchByCode(rawCode: string): Promise<ProductSearchResult> {
    const code = normalizeCode(rawCode ?? '');
    if (!code) throw validationError('code', 'REQUIRED');

    const ids = await this.repo.findProductIdsByCode(code);
    return this.buildResult(ids, new Map());
  }

  vehicleBrands() {
    return this.repo.findBrands();
  }

  async vehicleModels(brandId: bigint | null | undefined) {
    if (brandId == null) throw validationError('brandId', 'REQUIRED');
    return this.repo.findModels(brandId);
  }

  async vehicleYears(modelId: bigint | null | undefined) {
    if (modelId == null) throw validationError('modelId', 'REQUIRED');
    return vehicleYears(
      await this.repo.findYearRanges(modelId),
      new Date().getFullYear(),
    );
  }

  async searchByVehicle(
    input: VehicleSearchInput,
  ): Promise<VehicleSearchResult> {
    const { brandId, modelId, year, carId, categoryId } = input;
    if (brandId == null) throw validationError('brandId', 'REQUIRED');
    if (modelId == null) throw validationError('modelId', 'REQUIRED');
    if (year == null) throw validationError('year', 'REQUIRED');
    if (
      !Number.isInteger(year) ||
      year < MIN_YEAR ||
      year > new Date().getFullYear() + 1
    ) {
      throw validationError('year', 'INVALID');
    }

    const category =
      categoryId != null
        ? await this.repo.findCategoryTree(categoryId)
        : undefined;
    if (category === null) throw validationError('categoryId', 'INVALID');

    const cars = await this.repo.findCars({ brandId, modelId, year });
    if (cars.length === 0)
      return asResult(await this.buildResult([], new Map()));

    let car = cars[0];
    if (carId != null) {
      const chosen = cars.find((c) => c.id === carId);
      if (!chosen) throw validationError('carId', 'INVALID');
      car = chosen;
    } else if (cars.length > 1) {
      return {
        __typename: 'VariantRequired',
        kind: 'VEHICLE',
        field: 'carId',
        variable: t('search.variant.engine'),
        options: cars.map((c) => ({
          value: c.id.toString(),
          label: carLabel(c),
        })),
      };
    }

    let compatibilities = await this.repo.findCompatibilities(
      car,
      category?.ids,
    );

    const wanted = input.determinantValue?.trim();
    if (wanted) {
      const key = wanted.toLocaleLowerCase('es');
      compatibilities = compatibilities.filter(
        (c) =>
          c.determinantValue === null ||
          c.determinantValue.toLocaleLowerCase('es') === key,
      );
    } else if (category?.determinantVariableName) {
      const values = [
        ...new Set(
          compatibilities
            .map((c) => c.determinantValue)
            .filter((v): v is string => !!v),
        ),
      ];
      if (values.length > 1) {
        return {
          __typename: 'VariantRequired',
          kind: 'TECHNICAL',
          field: 'determinantValue',
          variable: category.determinantVariableName,
          options: values
            .sort((a, b) => a.localeCompare(b, 'es'))
            .map((v) => ({ value: v, label: v })),
        };
      }
    }

    const byProduct = new Map<bigint, PublicCompatibility>();
    for (const c of compatibilities) {
      const current = byProduct.get(c.productId);
      if (!current) {
        byProduct.set(c.productId, {
          level: c.level,
          determinantValue: c.determinantValue,
          sources: [c.source],
        });
        continue;
      }
      if (c.level === 'VEHICLE') current.level = 'VEHICLE';
      current.determinantValue ??= c.determinantValue;
      if (
        !current.sources.some(
          (s) => s.title === c.source.title && s.version === c.source.version,
        )
      ) {
        current.sources.push(c.source);
      }
    }
    for (const id of await this.repo.findUniversalProductIds(category?.ids)) {
      if (!byProduct.has(id))
        byProduct.set(id, {
          level: 'UNIVERSAL',
          determinantValue: null,
          sources: [],
        });
    }

    return asResult(await this.buildResult([...byProduct.keys()], byProduct));
  }

  /** Public summaries of the active products among `ids` (inactive ones are left out). */
  async summaries(ids: bigint[]): Promise<Map<bigint, PublicProductSummary>> {
    if (ids.length === 0) return new Map();
    const [products, rate] = await Promise.all([this.repo.findProducts(ids), this.repo.findLatestRate()]);
    return new Map(products.map((p) => [p.id, toSummary(p, rate)]));
  }

  /** Builds the public response for the given products, in the given order. */
  private async buildResult(
    ids: bigint[],
    compatibility: Map<bigint, PublicCompatibility>,
  ): Promise<ProductSearchResult> {
    if (ids.length === 0)
      return { total: 0, items: [], emptyMessage: emptyMessage() };

    const [products, equivalences, rate] = await Promise.all([
      this.repo.findProducts(ids),
      this.repo.findEquivalences(ids),
      this.repo.findLatestRate(),
    ]);
    const equivalentIds = [...new Set(equivalences.map((e) => e.equivalentId))];
    const equivalentProducts = equivalentIds.length
      ? await this.repo.findProducts(equivalentIds)
      : [];
    const byId = new Map(
      [...equivalentProducts, ...products].map((p) => [p.id, p]),
    );
    const found = new Set(products.map((p) => p.id));

    const items = ids
      .filter((id) => found.has(id))
      .map((id) => byId.get(id))
      .filter((p): p is ProductRecord => !!p)
      .map((p) => ({
        ...toSummary(p, rate),
        description: p.description,
        category: { name: p.category.name, slug: p.category.slug },
        alternateCodes: p.alternateCodes,
        technicalSpecs: p.technicalSpecs,
        equivalents: equivalences
          .filter((e) => e.productId === p.id)
          .map((e) => byId.get(e.equivalentId))
          .filter((e): e is ProductRecord => !!e)
          .map((e) => toSummary(e, rate)),
        compatibility: compatibility.get(p.id) ?? null,
      }));

    if (items.length === 0)
      return { total: 0, items: [], emptyMessage: emptyMessage() };
    return { total: items.length, items, emptyMessage: null };
  }
}

const asResult = (result: ProductSearchResult): VehicleSearchResult => ({
  __typename: 'ProductSearchResult',
  ...result,
});

const TRANSMISSION_LABELS: Record<TransmissionType, string> = {
  AUTOMATIC: 'Automática',
  MANUAL: 'Sincrónica',
  DUAL: 'Dual',
};
const DRIVE_TYPE_LABELS: Record<DriveType, string> = {
  FOUR_BY_TWO: '4x2',
  FOUR_BY_FOUR: '4x4',
  AWD: 'AWD',
};

/** "1.6L 4A-FE · Sincrónica · 4x4 · XLi" (the trim is a database value) */
function carLabel(car: CarRecord): string {
  return [
    `${car.engine.displacementL}L ${car.engine.code}`,
    car.transmission && TRANSMISSION_LABELS[car.transmission],
    car.driveType && DRIVE_TYPE_LABELS[car.driveType],
    car.versionTrim,
  ]
    .filter(Boolean)
    .join(' · ');
}

function toSummary(
  p: ProductRecord,
  rate: RateRecord | null,
): PublicProductSummary {
  return {
    id: p.publicId,
    oemCode: p.oemCode,
    name: p.name,
    manufacturerBrand: p.manufacturerBrand,
    availability: new Prisma.Decimal(p.qtyAvailable).minus(p.qtyReserved).gt(0)
      ? 'AVAILABLE'
      : 'OUT_OF_STOCK',
    price: toQuote(p.priceUsd, rate),
  };
}
