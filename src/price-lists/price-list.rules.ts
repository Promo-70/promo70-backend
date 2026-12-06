import { decimal, optionalText, present, requiredText } from '../common/input.js';
import { validationError } from '../common/validation-error.js';
import type { CustomerCategory } from '../graphql/generated/enums.js';
import type { PriceListCreateInput, PriceListRuleUpdateInput } from './price-list.types.js';

/** Validation of price-list input, without database access. Returns only the columns to write. */

const CODE = /^[A-Z0-9_-]+$/;
const PCT = { scale: 2, precision: 6, greaterThan: -100 };
const MONEY = { scale: 2, precision: 18, min: 0 };
const QTY = { scale: 3, precision: 18, greaterThan: 0 };

function defined<T extends Record<string, unknown>>(data: T): Partial<T> {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export function priceListData(input: PriceListCreateInput, create: boolean) {
  const rawCode = present('code', input.code, create);
  const code = rawCode === undefined ? undefined : requiredText('code', rawCode, 30).toUpperCase();
  if (code !== undefined && !CODE.test(code)) throw validationError('code', 'INVALID');
  const name = present('name', input.name, create);
  const pct = present('defaultAdjustmentPct', input.defaultAdjustmentPct, false);

  return defined({
    code,
    name: name === undefined ? undefined : requiredText('name', name, 150),
    description: optionalText('description', input.description, 10_000),
    defaultAdjustmentPct: pct === undefined ? undefined : decimal('defaultAdjustmentPct', pct, PCT),
    customerCategory: input.customerCategory as CustomerCategory | null | undefined,
    validFrom: input.validFrom,
    validTo: input.validTo,
    isActive: present('isActive', input.isActive, false),
  });
}

/** The validity window, with the values the list will have after the change. */
export function validity(validFrom: Date | null, validTo: Date | null) {
  if (validFrom && validTo && validTo <= validFrom) throw validationError('validTo', 'INVALID');
}

/** A rule applies to one product or to one category, never both. */
export function ruleTarget(productId: bigint | null | undefined, productCategoryId: bigint | null | undefined) {
  if (productId == null && productCategoryId == null) throw validationError('productId', 'REQUIRED');
  if (productId != null && productCategoryId != null) throw validationError('productCategoryId', 'INVALID');
  return { productId: productId ?? null, productCategoryId: productCategoryId ?? null };
}

/**
 * A rule has a fixed price or an adjustment, never both. On update, sending one
 * switches the rule to it (the other is cleared); sending neither leaves it alone.
 */
export function rulePrice(input: Pick<PriceListRuleUpdateInput, 'fixedPriceUsd' | 'adjustmentPct'>, create: boolean) {
  const fixed = input.fixedPriceUsd ?? null;
  const pct = input.adjustmentPct ?? null;
  if (fixed !== null && pct !== null) throw validationError('adjustmentPct', 'INVALID');
  if (fixed === null && pct === null) {
    if (create || input.fixedPriceUsd === null || input.adjustmentPct === null) throw validationError('fixedPriceUsd', 'REQUIRED');
    return {};
  }
  return {
    fixedPriceUsd: fixed === null ? null : decimal('fixedPriceUsd', fixed, MONEY),
    adjustmentPct: pct === null ? null : decimal('adjustmentPct', pct, PCT),
  };
}

export function minQty(value: string | null | undefined, create: boolean): string | undefined {
  const qty = present('minQty', value, false);
  if (qty === undefined) return create ? '1' : undefined;
  return decimal('minQty', qty, QTY);
}
