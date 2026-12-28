import { t } from '@nestjs/i18n';
import { Prisma } from '../generated/prisma/client.js';
import { validationError } from '../common/validation-error.js';
import '../i18n/translations.js';

/** A price list as the algorithm needs it. */
export interface ListRecord {
  id: bigint;
  defaultAdjustmentPct: string;
  validFrom: Date | null;
  validTo: Date | null;
  isActive: boolean;
}

/** An exception of a list, for a product or a category. Exactly one of fixedPriceUsd / adjustmentPct is set. */
export interface RuleRecord {
  /** PriceListRule.id, recorded on quotation lines (SaleLine.price_list_rule_id). */
  id?: bigint;
  productId: bigint | null;
  productCategoryId: bigint | null;
  minQty: string;
  fixedPriceUsd: string | null;
  adjustmentPct: string | null;
}

/** The rate used for a quote. */
export interface QuoteRate {
  value: string;
  effectiveDate: Date;
}

/** Price shown to customers, in both currencies (GC-02). */
export interface Quote {
  usd: string | null;
  ves: string | null;
  rateValue: string | null;
  rateDate: Date | null;
  quoteRequired: boolean;
  /** "Request a quote" text, translated; null when there is a price */
  quoteMessage: string | null;
}

const money = (value: Prisma.Decimal) =>
  value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

/** Quantity asked for: a number greater than 0 (VAL-001 on quantity otherwise). Defaults to 1. */
export function quantity(raw: number | null | undefined): Prisma.Decimal {
  if (raw == null) return new Prisma.Decimal(1);
  if (!Number.isFinite(raw) || raw <= 0)
    throw validationError('quantity', 'INVALID');
  return new Prisma.Decimal(raw);
}

/** Whether a list can be used now: active and inside its validity (valid_to excluded). */
export function inForce(
  list: ListRecord | null,
  now: Date,
): list is ListRecord {
  if (!list?.isActive) return false;
  if (list.validFrom && list.validFrom > now) return false;
  return !(list.validTo && list.validTo <= now);
}

/** The lists a customer may be priced with, as the repository reads them. */
export interface CustomerListSet {
  /** Partner.price_list_id */
  assigned: ListRecord | null;
  /** The default list of the partner's customer_category (PriceList.customer_category) */
  byCategory: ListRecord | null;
  /** Lists allowed for the partner's customer_category (PriceListCustomerCategory), by code */
  allowed?: ListRecord[];
}

/**
 * Lists compatible with a customer, active and in force, without repeats and in order of preference:
 * the list assigned to the customer, the default list of their category, then the lists allowed for
 * their category by code. The first one is the default list of a sale; none means base prices.
 */
export function compatibleLists(
  lists: CustomerListSet | null,
  now: Date,
): ListRecord[] {
  if (!lists) return [];
  const out: ListRecord[] = [];
  for (const list of [lists.assigned, lists.byCategory, ...(lists.allowed ?? [])]) {
    if (inForce(list, now) && !out.some((l) => l.id === list.id)) out.push(list);
  }
  return out;
}

/** Base price with a percentage applied: -10 = 10 % off, 15 = 15 % more. */
export function adjust(base: Prisma.Decimal, pct: string): Prisma.Decimal {
  return money(base.mul(new Prisma.Decimal(100).plus(pct)).div(100));
}

/** The applicable rule with the largest min_qty that is not above the quantity, or null. */
export function pickRule<R extends RuleRecord>(
  rules: R[],
  qty: Prisma.Decimal,
): R | null {
  let best: R | null = null;
  for (const rule of rules) {
    if (new Prisma.Decimal(rule.minQty).gt(qty)) continue;
    if (!best || new Prisma.Decimal(rule.minQty).gt(best.minQty)) best = rule;
  }
  return best;
}

const fromRule = (rule: RuleRecord, base: Prisma.Decimal) =>
  rule.fixedPriceUsd != null
    ? money(new Prisma.Decimal(rule.fixedPriceUsd))
    : adjust(base, rule.adjustmentPct ?? '0');

/**
 * USD price of a product for a list and a quantity (the PriceList note of the data model):
 * 1. no list: Product.price_usd;
 * 2. the product's rule with the largest min_qty <= quantity;
 * 3. otherwise the rule of the nearest category in the tree (its own, then its parents) with the
 *    largest applicable min_qty;
 * 4. otherwise Product.price_usd adjusted by the list's default_adjustment_pct.
 *
 * `categoryIds` is the product's category followed by its ancestors, nearest first.
 */
export function listPrice(input: ListPriceInput): Prisma.Decimal {
  return listPriceDetail(input).price;
}

export interface ListPriceInput {
  basePrice: string;
  list: ListRecord | null;
  rules: RuleRecord[];
  categoryIds: bigint[];
  qty: Prisma.Decimal;
  productId: bigint;
}

/** listPrice plus the rule it applied (null for the base price or the list's general percentage). */
export function listPriceDetail(input: ListPriceInput): { price: Prisma.Decimal; rule: RuleRecord | null } {
  const base = new Prisma.Decimal(input.basePrice);
  if (!input.list) return { price: money(base), rule: null };

  const productRule = pickRule(
    input.rules.filter((r) => r.productId === input.productId),
    input.qty,
  );
  if (productRule) return { price: fromRule(productRule, base), rule: productRule };

  for (const categoryId of input.categoryIds) {
    const rule = pickRule(
      input.rules.filter((r) => r.productCategoryId === categoryId),
      input.qty,
    );
    if (rule) return { price: fromRule(rule, base), rule };
  }
  return { price: adjust(base, input.list.defaultAdjustmentPct), rule: null };
}

/** The only USD to VES conversion (GC-02): ves = usd × rate, 2 decimals, ROUND_HALF_UP. */
export function usdToVes(
  usd: Prisma.Decimal | string,
  rate: Prisma.Decimal | string,
): string {
  return money(new Prisma.Decimal(usd).mul(rate)).toFixed(2);
}

/**
 * Price shown to customers in both currencies, converted with usdToVes.
 * No price (0 or less): no amounts and quoteRequired. No rate: USD only; no rate is made up.
 */
export function toQuote(
  usd: Prisma.Decimal | string,
  rate: QuoteRate | null,
): Quote {
  const price = new Prisma.Decimal(usd);
  if (price.lte(0)) {
    return {
      usd: null,
      ves: null,
      rateValue: null,
      rateDate: null,
      quoteRequired: true,
      quoteMessage: t('errors.pricing.quoteRequired'),
    };
  }
  return {
    usd: money(price).toFixed(2),
    ves: rate ? usdToVes(price, rate.value) : null,
    rateValue: rate ? new Prisma.Decimal(rate.value).toFixed(6) : null,
    rateDate: rate?.effectiveDate ?? null,
    quoteRequired: false,
    quoteMessage: null,
  };
}
