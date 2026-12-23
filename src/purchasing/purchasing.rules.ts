import { Prisma } from '../generated/prisma/client.js';
import { validationError } from '../common/validation-error.js';
import { decimal } from '../common/input.js';

/** A reposition rule with the stock figures the suggestion needs. */
export interface RuleStock {
  minQty: string;
  maxQty: string;
  isActive: boolean;
  /** Sellable AVAILABLE stock in the rule's warehouse, net of reservations */
  available: string;
  /** Ordered and not yet received on APPROVED and PARTIALLY_RECEIVED orders */
  pending: string;
}

/**
 * Quantity to order for a rule (SE-05): only when the available stock is below the reorder point
 * (min_qty). Suggests max_qty - (available + pending), 3 decimals; null when nothing has to be ordered.
 */
export function suggestedQty(rule: RuleStock): Prisma.Decimal | null {
  if (!rule.isActive) return null;
  const available = new Prisma.Decimal(rule.available);
  if (available.gte(rule.minQty)) return null;
  const qty = new Prisma.Decimal(rule.maxQty)
    .minus(available)
    .minus(rule.pending)
    .toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
  return qty.gt(0) ? qty : null;
}

export interface OrderLineInput {
  productId?: bigint | null;
  orderedQty?: string | null;
  unitCostUsd?: string | null;
}

export interface OrderLine {
  productId: bigint;
  orderedQty: Prisma.Decimal;
  unitCostUsd: Prisma.Decimal;
  subtotalUsd: Prisma.Decimal;
}

/** Validates the lines of a purchase order and computes each subtotal (2 decimals, half up). */
export function orderLines(
  lines: OrderLineInput[] | null | undefined,
): OrderLine[] {
  if (!lines?.length) throw validationError('lines', 'REQUIRED');
  if (lines.length > 500) throw validationError('lines', 'INVALID');
  const seen = new Set<bigint>();
  return lines.map((line) => {
    if (line.productId == null) throw validationError('productId', 'REQUIRED');
    if (seen.has(line.productId)) throw validationError('productId', 'INVALID');
    seen.add(line.productId);
    if (!line.orderedQty?.trim())
      throw validationError('orderedQty', 'REQUIRED');
    if (!line.unitCostUsd?.trim())
      throw validationError('unitCostUsd', 'REQUIRED');
    const orderedQty = new Prisma.Decimal(
      decimal('orderedQty', line.orderedQty, {
        scale: 3,
        precision: 18,
        greaterThan: 0,
      }),
    );
    const unitCostUsd = new Prisma.Decimal(
      decimal('unitCostUsd', line.unitCostUsd, {
        scale: 2,
        precision: 18,
        min: 0,
      }),
    );
    const subtotalUsd = orderedQty
      .mul(unitCostUsd)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    return { productId: line.productId, orderedQty, unitCostUsd, subtotalUsd };
  });
}

/** Order total: the exact sum of the line subtotals. Taxes on purchases are not computed yet (0). */
export function orderTotal(lines: OrderLine[]): Prisma.Decimal {
  return lines.reduce(
    (sum, line) => sum.plus(line.subtotalUsd),
    new Prisma.Decimal(0),
  );
}

/** Purchase order number from the database sequence: OC-000123. */
export function orderNumber(sequence: bigint): string {
  return `OC-${sequence.toString().padStart(6, '0')}`;
}

/** Supplier lead time in days (0 to 365) and conditions (up to 2000 characters). */
export function supplierTerms(input: {
  leadTimeDays?: number | null;
  conditions?: string | null;
}) {
  const data: {
    supplierLeadTimeDays?: number | null;
    supplierConditions?: string | null;
  } = {};
  if (input.leadTimeDays !== undefined) {
    if (
      input.leadTimeDays !== null &&
      (!Number.isInteger(input.leadTimeDays) ||
        input.leadTimeDays < 0 ||
        input.leadTimeDays > 365)
    ) {
      throw validationError('leadTimeDays', 'INVALID');
    }
    data.supplierLeadTimeDays = input.leadTimeDays;
  }
  if (input.conditions !== undefined) {
    const text = input.conditions?.trim() || null;
    if (text && text.length > 2000)
      throw validationError('conditions', 'INVALID');
    data.supplierConditions = text;
  }
  return data;
}

/** Valid status changes of a purchase order decided by a reviewer (SE-06). */
const TRANSITIONS: Record<string, readonly string[]> = {
  PENDING_APPROVAL: ['APPROVED', 'REJECTED'],
};

export function canTransition(from: string, to: string): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Whether approving an order of this total needs more than purchasing.order.approve: true when a
 * limit is set (> 0) and the total is above it. A limit of 0 means no limit.
 */
export function exceedsApprovalLimit(
  totalUsd: Prisma.Decimal | string,
  limitUsd: Prisma.Decimal | string,
): boolean {
  const limit = new Prisma.Decimal(limitUsd);
  return limit.gt(0) && new Prisma.Decimal(totalUsd).gt(limit);
}

/** Reason of an approval or rejection: required (RN-18), up to 1000 characters. */
export function decisionReason(raw: string | null | undefined): string {
  const text = raw?.trim();
  if (!text) throw validationError('reason', 'REQUIRED');
  if (text.length > 1000) throw validationError('reason', 'INVALID');
  return text;
}
