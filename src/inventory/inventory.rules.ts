import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { decimal } from '../common/input.js';
import { validationError } from '../common/validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import type {
  ItemCondition,
  StockLocationType,
} from '../generated/prisma/enums.js';
import '../i18n/translations.js';

export interface ReceiptLineInput {
  productId?: bigint | null;
  doneQty?: string | null;
  condition?: ItemCondition | null;
  /** Overrides the receipt's destLocationId for this line (e.g. damaged units go to another place) */
  locationId?: bigint | null;
  lotId?: bigint | null;
  scannedByCamera?: boolean | null;
}

export interface ReceiptLine {
  productId: bigint;
  doneQty: Prisma.Decimal;
  condition: ItemCondition;
  locationId: bigint;
  lotId: bigint | null;
  scannedByCamera: boolean;
}

/**
 * Validates the lines of a receipt (SE-07). A product may come in several lines when part of it is
 * damaged; the same product, condition, location and lot twice is INVALID.
 */
export function receiptLines(
  lines: ReceiptLineInput[] | null | undefined,
  destLocationId: bigint | null | undefined,
  defaultCondition: ItemCondition,
): ReceiptLine[] {
  if (!lines?.length) throw validationError('lines', 'REQUIRED');
  if (lines.length > 500) throw validationError('lines', 'INVALID');
  const seen = new Set<string>();
  return lines.map((line) => {
    if (line.productId == null) throw validationError('productId', 'REQUIRED');
    if (!line.doneQty?.trim()) throw validationError('doneQty', 'REQUIRED');
    const locationId = line.locationId ?? destLocationId;
    if (locationId == null) throw validationError('destLocationId', 'REQUIRED');
    const condition = line.condition ?? defaultCondition;
    const lotId = line.lotId ?? null;
    const key = `${line.productId}|${condition}|${locationId}|${lotId ?? ''}`;
    if (seen.has(key)) throw validationError('productId', 'INVALID');
    seen.add(key);
    const doneQty = new Prisma.Decimal(
      decimal('doneQty', line.doneQty, {
        scale: 3,
        precision: 18,
        greaterThan: 0,
      }),
    );
    return {
      productId: line.productId,
      doneQty,
      condition,
      locationId,
      lotId,
      scannedByCamera: line.scannedByCamera ?? false,
    };
  });
}

/**
 * Where each condition may go: good units to a sellable internal location; damaged units to a DAMAGED
 * location; units in custody to a CUSTODY location. None of the last two is sellable.
 */
export function locationAllows(
  condition: ItemCondition,
  location: {
    locationType: StockLocationType;
    isSellable: boolean;
    isActive: boolean;
  },
): boolean {
  if (!location.isActive) return false;
  switch (condition) {
    case 'AVAILABLE':
      return location.locationType === 'INTERNAL' && location.isSellable;
    case 'DAMAGED':
      return location.locationType === 'DAMAGED';
    case 'IN_CUSTODY':
      return location.locationType === 'CUSTODY';
  }
}

export function locationNotAllowed(): GraphQLError {
  return new GraphQLError(t('errors.inventory.locationNotAllowed'), {
    extensions: {
      code: 'VAL-001',
      details: { field: 'destLocationId', reason: 'INVALID' },
    },
  });
}

export function documentRequired(
  field: 'purchaseId' | 'warrantyClaimId',
): GraphQLError {
  return new GraphQLError(t('errors.inventory.documentRequired'), {
    extensions: { code: 'VAL-001', details: { field, reason: 'REQUIRED' } },
  });
}

export function exceedsOrdered(): GraphQLError {
  return new GraphQLError(t('errors.inventory.exceedsOrdered'), {
    extensions: {
      code: 'VAL-001',
      details: { field: 'doneQty', reason: 'INVALID' },
    },
  });
}

/** Total received per product in this receipt. */
export function totalsByProduct(
  lines: ReceiptLine[],
): Map<bigint, Prisma.Decimal> {
  const totals = new Map<bigint, Prisma.Decimal>();
  for (const line of lines)
    totals.set(
      line.productId,
      (totals.get(line.productId) ?? new Prisma.Decimal(0)).plus(line.doneQty),
    );
  return totals;
}

export interface OrderedLine {
  purchaseLineId: bigint;
  productId: bigint;
  orderedQty: Prisma.Decimal | string;
  receivedQty: Prisma.Decimal | string;
}

export interface ReceiptDifference {
  purchaseLineId: bigint;
  productId: bigint;
  orderedQty: string;
  /** Received before this receipt */
  previouslyReceivedQty: string;
  receivedNowQty: string;
  /** Still missing after this receipt (shortage); 0 when complete */
  shortageQty: string;
  /** Received above the ordered quantity; 0 unless allowed */
  excessQty: string;
}

/** Ordered against received, per purchase line, after adding this receipt (RF-01). */
export function receiptDifferences(
  ordered: OrderedLine[],
  now: Map<bigint, Prisma.Decimal>,
): ReceiptDifference[] {
  return ordered.map((line) => {
    const orderedQty = new Prisma.Decimal(line.orderedQty);
    const before = new Prisma.Decimal(line.receivedQty);
    const received = now.get(line.productId) ?? new Prisma.Decimal(0);
    const after = before.plus(received);
    return {
      purchaseLineId: line.purchaseLineId,
      productId: line.productId,
      orderedQty: orderedQty.toString(),
      previouslyReceivedQty: before.toString(),
      receivedNowQty: received.toString(),
      shortageQty: Prisma.Decimal.max(orderedQty.minus(after), 0).toString(),
      excessQty: Prisma.Decimal.max(after.minus(orderedQty), 0).toString(),
    };
  });
}

/** RECEIVED when every line is complete, otherwise PARTIALLY_RECEIVED (RF-05). */
export function purchaseStatusAfter(
  differences: ReceiptDifference[],
): 'RECEIVED' | 'PARTIALLY_RECEIVED' {
  return differences.every((d) => new Prisma.Decimal(d.shortageQty).isZero())
    ? 'RECEIVED'
    : 'PARTIALLY_RECEIVED';
}

export function pickingNumber(prefix: 'REC' | 'DEV', seq: bigint): string {
  return `${prefix}-${seq.toString().padStart(6, '0')}`;
}

export interface CountLineInput {
  productId?: bigint | null;
  lotId?: bigint | null;
  countedQty?: string | null;
}

export interface CountLine {
  productId: bigint;
  lotId: bigint | null;
  countedQty: Prisma.Decimal;
}

const QTY = /^\d{1,15}(\.\d{1,3})?$/;
const MAX_COUNT_LINES = 200;

/**
 * Lines of a physical count (SE-08): 1 to 200, each product and lot once, the counted quantity
 * zero or more with up to 3 decimals.
 */
export function countLines(
  raw: CountLineInput[] | null | undefined,
): CountLine[] {
  if (!raw?.length) throw validationError('lines', 'REQUIRED');
  if (raw.length > MAX_COUNT_LINES) throw validationError('lines', 'INVALID');
  const seen = new Set<string>();
  return raw.map((line, i) => {
    if (line.productId == null)
      throw validationError(`lines.${i}.productId`, 'REQUIRED');
    const qty = line.countedQty?.trim();
    if (!qty) throw validationError(`lines.${i}.countedQty`, 'REQUIRED');
    if (!QTY.test(qty))
      throw validationError(`lines.${i}.countedQty`, 'INVALID');
    const key = `${line.productId}|${line.lotId ?? ''}`;
    if (seen.has(key)) throw validationError(`lines.${i}.productId`, 'INVALID');
    seen.add(key);
    return {
      productId: line.productId,
      lotId: line.lotId ?? null,
      countedQty: new Prisma.Decimal(qty),
    };
  });
}

/** Counted minus registered: positive is a surplus, negative a shortage. */
export function countDifference(
  counted: Prisma.Decimal,
  system: Prisma.Decimal,
): Prisma.Decimal {
  return counted.minus(system);
}

/** A count with no difference is recorded as approved; otherwise it waits for a supervisor. */
export function countStatusAfterSubmit(
  differences: readonly Prisma.Decimal[],
): 'APPROVED' | 'PENDING_APPROVAL' {
  return differences.every((d) => d.isZero()) ? 'APPROVED' : 'PENDING_APPROVAL';
}

/** Only a count pending approval is approved or rejected, and never by the user who counted it. */
export function canReview(
  count: { status: string; countedBy: bigint },
  reviewer: bigint,
): 'OK' | 'NOT_PENDING' | 'SELF_REVIEW' {
  if (count.status !== 'PENDING_APPROVAL') return 'NOT_PENDING';
  return count.countedBy === reviewer ? 'SELF_REVIEW' : 'OK';
}

export const ADJUSTMENT_REASONS = ['COUNT_DIFF', 'SHRINKAGE_DAMAGE'] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

/** Reason of the adjustment: a count difference (default) or shrinkage and damage. */
export function adjustmentReason(
  raw: string | null | undefined,
): AdjustmentReason {
  const value = raw?.trim().toUpperCase();
  if (!value) return 'COUNT_DIFF';
  if (!(ADJUSTMENT_REASONS as readonly string[]).includes(value))
    throw validationError('reason', 'INVALID');
  return value as AdjustmentReason;
}

/** Required text of a review (cause of an approval, reason of a rejection), up to 500 characters. */
export function reviewText(
  raw: string | null | undefined,
  field: string,
): string {
  const value = raw?.trim() ?? '';
  if (!value) throw validationError(field, 'REQUIRED');
  if (value.length > 500) throw validationError(field, 'INVALID');
  return value;
}
