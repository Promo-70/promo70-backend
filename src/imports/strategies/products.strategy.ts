import { Injectable } from '@nestjs/common';
import { GraphQLError } from 'graphql';
import { productData } from '../../catalog/catalog.rules.js';
import type { ProductCreateInput } from '../../catalog/catalog.types.js';
import type { Tx } from '../../common/transaction.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { ProductFitmentType } from '../../graphql/generated/enums.js';
import {
  duplicates,
  RowCheck,
  type CsvRecord,
  type ImportSummary,
  type RowError,
  type RowReason,
  type TemplateColumn,
} from '../imports.rules.js';
import type { Can, ImportStrategy, RowResult } from './import-strategy.js';

const FITMENT_TYPES = ['SPECIFIC', 'UNIVERSAL'] as const;

export interface ExistingProduct {
  id: bigint;
  priceUsd: Prisma.Decimal;
  costUsd: Prisma.Decimal;
  fitmentType: ProductFitmentType;
  hasCompatibilities: boolean;
}

/** References the file names, read once (RT-06). Keys are upper case. */
export interface ProductsContext {
  categories: Map<string, bigint>;
  units: Map<string, bigint>;
  manufacturers: Map<string, bigint>;
  taxes: Map<string, bigint>;
  existing: Map<string, ExistingProduct>;
}

export interface ProductItem {
  row: number;
  internalSku: string;
  /** Set when the SKU already exists: the row updates that product. */
  existingId: bigint | null;
  data: Prisma.ProductUncheckedCreateInput;
}

/** Template column for each productData field, to report its errors on the column. */
const COLUMN_OF: Record<string, string> = {
  categoryId: 'category_slug',
  unitMeasureId: 'unit_code',
  manufacturerId: 'manufacturer',
  taxId: 'tax_code',
  oemCode: 'oem_code',
  internalSku: 'internal_sku',
  name: 'name',
  description: 'description',
  fitmentType: 'fitment_type',
  priceUsd: 'price_usd',
  costUsd: 'cost_usd',
  isActive: 'is_active',
};

/**
 * PRODUCTS: creates or updates parts by internal SKU (RT-05), with the catalog rules of SE-03.
 * On an existing SKU, empty optional cells keep the current value. Changing the price or the cost of
 * an existing product needs pricing.price.update or pricing.cost.update, as in the catalog (GC-01).
 */
@Injectable()
export class ProductsStrategy implements ImportStrategy<
  ProductsContext,
  ProductItem
> {
  readonly type = 'PRODUCTS' as const;
  readonly permission = 'imports.products.create';
  readonly columns: readonly TemplateColumn[] = [
    {
      name: 'internal_sku',
      required: true,
      description: 'Internal code, up to 100 characters; the key of the row',
    },
    {
      name: 'oem_code',
      required: true,
      description: 'Original OEM code, up to 100 characters',
    },
    { name: 'name', required: true, description: 'Up to 250 characters' },
    { name: 'description', required: false, description: 'Free text' },
    {
      name: 'category_slug',
      required: true,
      description:
        'Slug of an existing category, e.g. motor/filtros/filtro-de-aceite',
    },
    {
      name: 'unit_code',
      required: true,
      description: 'Code of an existing unit of measure, e.g. UND',
    },
    {
      name: 'manufacturer',
      required: true,
      description: 'Name of an existing manufacturer',
    },
    {
      name: 'tax_code',
      required: false,
      description: 'Code of an existing tax',
    },
    {
      name: 'fitment_type',
      required: false,
      description: 'SPECIFIC (default) or UNIVERSAL',
    },
    {
      name: 'price_usd',
      required: true,
      description: 'List price in USD, up to 2 decimals, dot as separator',
    },
    {
      name: 'cost_usd',
      required: false,
      description: 'Cost in USD, up to 2 decimals',
    },
    {
      name: 'is_active',
      required: false,
      description: 'true or false; default true',
    },
  ];
  readonly example = {
    internal_sku: 'FIL-0001',
    oem_code: '90915-YZZE1',
    name: 'Filtro de aceite Toyota',
    description: 'Filtro de aceite para motores 1ZZ y 2ZR',
    category_slug: 'motor/filtros/filtro-de-aceite',
    unit_code: 'UND',
    manufacturer: 'Denso',
    tax_code: '',
    fitment_type: 'SPECIFIC',
    price_usd: '8.50',
    cost_usd: '4.20',
    is_active: 'true',
  };

  async load(records: readonly CsvRecord[], db: Tx): Promise<ProductsContext> {
    const values = (column: string) => [
      ...new Set(
        records.map((r) => (r.values[column] ?? '').trim()).filter(Boolean),
      ),
    ];
    const skus = values('internal_sku').map((s) => s.toUpperCase());
    const slugs = values('category_slug');
    const [categories, units, manufacturers, taxes, existing] =
      await Promise.all([
        slugs.length
          ? db.productCategory.findMany({
              where: { slug: { in: slugs } },
              select: { id: true, slug: true },
            })
          : [],
        db.unitMeasure.findMany({ select: { id: true, code: true } }),
        db.manufacturer.findMany({ select: { id: true, name: true } }),
        db.tax.findMany({ select: { id: true, code: true } }),
        skus.length
          ? db.$queryRaw<
              Array<ExistingProduct & { sku: string }>
            >`SELECT p.id, upper(p.internal_sku) AS sku, p.price_usd AS "priceUsd", p.cost_usd AS "costUsd",
                   p.fitment_type::text AS "fitmentType",
                   EXISTS (SELECT 1 FROM "ProductCompatibility" c WHERE c.product_id = p.id) AS "hasCompatibilities"
            FROM "Product" p WHERE upper(p.internal_sku) = ANY(${skus}::text[])`
          : [],
      ]);
    return {
      categories: new Map(categories.map((c) => [c.slug.toUpperCase(), c.id])),
      units: new Map(units.map((u) => [u.code.toUpperCase(), u.id])),
      manufacturers: new Map(
        manufacturers.map((m) => [m.name.toUpperCase(), m.id]),
      ),
      taxes: new Map(taxes.map((t) => [t.code.toUpperCase(), t.id])),
      existing: new Map(
        existing.map((p) => [
          p.sku,
          {
            id: p.id,
            priceUsd: new Prisma.Decimal(p.priceUsd),
            costUsd: new Prisma.Decimal(p.costUsd),
            fitmentType: p.fitmentType,
            hasCompatibilities: p.hasCompatibilities,
          },
        ]),
      ),
    };
  }

  validateRow(
    record: CsvRecord,
    ctx: ProductsContext,
    can: Can,
  ): RowResult<ProductItem> {
    const check = new RowCheck(record);
    const sku = check.text('internal_sku', 100, true)?.toUpperCase();
    const existing = sku ? (ctx.existing.get(sku) ?? null) : null;
    const update = existing !== null;

    const ref = (
      column: string,
      map: Map<string, bigint>,
      required: boolean,
    ) => {
      const value = check.text(column, 250, required as true);
      if (!value) return value === null ? null : undefined;
      return map.get(value.toUpperCase()) ?? check.fail(column, 'NOT_FOUND');
    };
    const categoryId = ref('category_slug', ctx.categories, true);
    const unitMeasureId = ref('unit_code', ctx.units, true);
    const manufacturerId = ref('manufacturer', ctx.manufacturers, true);
    const taxId = ref('tax_code', ctx.taxes, false);
    const oemCode = check.text('oem_code', 100, true);
    const name = check.text('name', 250, true);
    const description = check.text('description', 10_000, false);
    const fitmentCell = record.values.fitment_type ?? '';
    const fitmentType = check.choice(
      'fitment_type',
      FITMENT_TYPES,
      existing?.fitmentType ?? 'SPECIFIC',
    );
    const priceUsd = check.decimal('price_usd', 2, true);
    const costUsd = check.decimal('cost_usd', 2, false);
    const isActive =
      (record.values.is_active ?? '') === '' && update
        ? undefined
        : check.boolean('is_active', true);
    if (check.errors.length > 0 || !sku) return { errors: check.errors };

    // Same normalization and limits as the catalog mutations (SE-03).
    let data: ReturnType<typeof productData>;
    try {
      data = productData(
        {
          categoryId,
          unitMeasureId,
          manufacturerId,
          taxId: taxId === null && update ? undefined : taxId,
          oemCode,
          internalSku: sku,
          name,
          description: description === null && update ? undefined : description,
          fitmentType: fitmentCell
            ? fitmentType
            : update
              ? undefined
              : fitmentType,
          priceUsd,
          costUsd: costUsd === null ? undefined : costUsd,
          isActive,
        } as ProductCreateInput,
        true,
      );
    } catch (error) {
      if (error instanceof GraphQLError) {
        const details = error.extensions.details as
          { field?: string; reason?: RowReason } | undefined;
        return {
          errors: [
            {
              row: record.row,
              field: COLUMN_OF[details?.field ?? ''] ?? details?.field ?? 'row',
              reason: details?.reason ?? 'INVALID',
            },
          ],
        };
      }
      throw error;
    }

    if (existing) {
      if (
        !existing.priceUsd.equals(data.priceUsd!) &&
        !can('pricing.price.update')
      )
        check.fail('price_usd', 'FORBIDDEN');
      if (
        data.costUsd !== undefined &&
        !existing.costUsd.equals(data.costUsd) &&
        !can('pricing.cost.update')
      )
        check.fail('cost_usd', 'FORBIDDEN');
      if (
        data.fitmentType === 'UNIVERSAL' &&
        existing.fitmentType !== 'UNIVERSAL' &&
        existing.hasCompatibilities
      )
        check.fail('fitment_type', 'CONFLICT');
      if (check.errors.length > 0) return { errors: check.errors };
    }

    const { technicalSpecs: _specs, ...columns } = data;
    return {
      errors: [],
      item: {
        row: record.row,
        internalSku: sku,
        existingId: existing?.id ?? null,
        data: columns as Prisma.ProductUncheckedCreateInput,
      },
    };
  }

  crossRowErrors(items: readonly ProductItem[]): RowError[] {
    return duplicates(
      items,
      (i) => i.internalSku,
      (i) => i.row,
      'internal_sku',
    );
  }

  plan(items: readonly ProductItem[]): ImportSummary {
    const update = items.filter((i) => i.existingId !== null).length;
    return { Product: { create: items.length - update, update } };
  }

  async apply(items: readonly ProductItem[], tx: Tx): Promise<ImportSummary> {
    let create = 0;
    let update = 0;
    const now = new Date();
    for (const item of items) {
      if (item.existingId !== null) {
        await tx.product.update({
          where: { id: item.existingId },
          data: { ...item.data, updatedAt: now },
        });
        update++;
      } else {
        await tx.product.create({ data: item.data });
        create++;
      }
    }
    return { Product: { create, update } };
  }
}
