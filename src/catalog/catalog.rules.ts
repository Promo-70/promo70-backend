import { decimal, optionalText, present, requiredText } from '../common/input.js';
import { validationError } from '../common/validation-error.js';
import type { ProductFitmentType } from '../graphql/generated/enums.js';
import { normalizeCode } from '../stock/code.js';
import type {
  ManufacturerBrandCreateInput,
  ProductAlternateCodeUpdateInput,
  ProductCategoryCreateInput,
  ProductCreateInput,
} from './catalog.types.js';

/**
 * Validation and normalization of catalog input, without database access. Each
 * function returns only the columns to write: on update, a field that was not sent
 * is left out, and a column that cannot be empty rejects null with REQUIRED.
 */

const MONEY = { scale: 2, precision: 18, min: 0 };
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;

function text(field: string, value: string | null | undefined, max: number, create: boolean): string | undefined {
  const v = present(field, value, create);
  return v === undefined ? undefined : requiredText(field, v, max);
}

function count(field: string, value: number | null | undefined): number | undefined {
  const v = present(field, value, false);
  if (v !== undefined && (!Number.isInteger(v) || v < 0)) throw validationError(field, 'INVALID');
  return v;
}

/** Removes undefined entries, so Prisma leaves those columns alone. */
function defined<T extends Record<string, unknown>>(data: T): Partial<T> {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export { present };

export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function categoryData(
  input: ProductCategoryCreateInput,
  { create, parentSlug }: { create: boolean; parentSlug?: string | null },
) {
  const name = text('name', input.name, 150, create);
  let slug: string | undefined;
  if (input.slug !== undefined && input.slug !== null && input.slug.trim()) {
    slug = input.slug.trim().toLowerCase();
  } else if (create) {
    slug = [parentSlug, slugify(name!)].filter(Boolean).join('/');
  } else if (input.slug === null) {
    throw validationError('slug', 'REQUIRED');
  }
  if (slug !== undefined && (!SLUG.test(slug) || slug.length > 150)) throw validationError('slug', 'INVALID');

  return defined({
    parentId: input.parentId,
    name,
    slug,
    sortOrder: count('sortOrder', input.sortOrder),
    warrantyCoverageDays: count('warrantyCoverageDays', input.warrantyCoverageDays),
    determinantVariableName: optionalText('determinantVariableName', input.determinantVariableName, 150),
    isActive: present('isActive', input.isActive, false),
  });
}

/** Whether `categoryId` appears in the chain from the new parent up to the root (the new parent included). */
export function isCycle(categoryId: bigint, newParentAndAncestors: bigint[]): boolean {
  return newParentAndAncestors.includes(categoryId);
}

export function manufacturerBrandData(input: ManufacturerBrandCreateInput, create: boolean) {
  return defined({
    name: text('name', input.name, 100, create),
    isActive: present('isActive', input.isActive, false),
  });
}

export function productData(input: ProductCreateInput, create: boolean) {
  const priceUsd = present('priceUsd', input.priceUsd, create);
  const costUsd = present('costUsd', input.costUsd, false);
  let technicalSpecs: Record<string, unknown> | null | undefined = undefined;
  if (input.technicalSpecs === null) technicalSpecs = null;
  else if (input.technicalSpecs !== undefined) {
    const specs = input.technicalSpecs;
    if (typeof specs !== 'object' || Array.isArray(specs)) throw validationError('technicalSpecs', 'INVALID');
    technicalSpecs = specs as Record<string, unknown>;
  }

  return defined({
    categoryId: present('categoryId', input.categoryId, create),
    unitMeasureId: present('unitMeasureId', input.unitMeasureId, create),
    taxId: input.taxId,
    oemCode: text('oemCode', input.oemCode, 100, create)?.toUpperCase(),
    internalSku: text('internalSku', input.internalSku, 100, create)?.toUpperCase(),
    name: text('name', input.name, 250, create),
    description: optionalText('description', input.description, 10_000),
    manufacturerBrandId: present('manufacturerBrandId', input.manufacturerBrandId, create),
    fitmentType: present<ProductFitmentType>('fitmentType', input.fitmentType, false),
    technicalSpecs,
    priceUsd: priceUsd === undefined ? undefined : decimal('priceUsd', priceUsd, MONEY),
    costUsd: costUsd === undefined ? undefined : decimal('costUsd', costUsd, MONEY),
    isActive: present('isActive', input.isActive, false),
  });
}

export function alternateCodeData(input: ProductAlternateCodeUpdateInput, productOemCode: string, create: boolean) {
  const alternateCode = text('alternateCode', input.alternateCode, 100, create)?.toUpperCase();
  if (alternateCode !== undefined && normalizeCode(alternateCode) === normalizeCode(productOemCode)) {
    throw validationError('alternateCode', 'INVALID');
  }
  return defined({
    alternateCode,
    brandReference: optionalText('brandReference', input.brandReference, 100),
  });
}

export function equivalencePair(productId: bigint | null | undefined, equivalentProductId: bigint | null | undefined) {
  const product = present('productId', productId, true)!;
  const equivalent = present('equivalentProductId', equivalentProductId, true)!;
  if (product === equivalent) throw validationError('equivalentProductId', 'INVALID');
  return { productId: product, equivalentProductId: equivalent };
}

/** A compatibility points to one vehicle or one engine, never both. */
export function compatibilityTarget(carId: bigint | null | undefined, engineId: bigint | null | undefined) {
  if (carId == null && engineId == null) throw validationError('carId', 'REQUIRED');
  if (carId != null && engineId != null) throw validationError('engineId', 'INVALID');
  return { carId: carId ?? null, engineId: engineId ?? null };
}

/** Required when the product category defines a determinant variable (RN-01); empty otherwise. */
export function determinantValue(value: string | null | undefined, variableName: string | null): string | null {
  const text = optionalText('determinantVariableValue', value, 150) ?? null;
  if (variableName && !text) throw validationError('determinantVariableValue', 'REQUIRED');
  if (!variableName && text) throw validationError('determinantVariableValue', 'INVALID');
  return text;
}
