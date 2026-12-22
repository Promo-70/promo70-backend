import { Prisma } from '../generated/prisma/client.js';
import { validationError } from '../common/validation-error.js';
import { SyncOperationType, SyncResolutionDecision } from './sync.types.js';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ReceiptSyncLine {
  productId: bigint;
  qty: string;
  destLocationId?: bigint;
  lotId?: bigint;
}

export interface ReceiptSyncPayload {
  purchaseId: string;
  destLocationId?: bigint;
  lines: ReceiptSyncLine[];
}

export interface InventoryCountSyncPayload {
  inventoryCountId?: bigint;
  locationId: bigint;
  productId: bigint;
  countedQty: Prisma.Decimal;
  baselineQty: Prisma.Decimal;
  baselineAt: Date;
}

export interface QuickOrderSyncLine {
  productId: bigint;
  qty: Prisma.Decimal;
  expectedPriceUsd: Prisma.Decimal;
}

export interface QuickOrderSyncPayload {
  customerId?: bigint;
  lines: QuickOrderSyncLine[];
}

export function assertValidUuid(value: unknown, field = 'publicId'): string {
  if (typeof value !== 'string' || !UUID_RE.test(value.trim())) {
    throw validationError(field, 'INVALID');
  }
  return value.trim();
}

export function validateBatchMeta(
  deviceId: unknown,
  operations: unknown,
  maxBatch: number,
): { deviceId: string } {
  if (typeof deviceId !== 'string' || !deviceId.trim()) {
    throw validationError('deviceId', 'REQUIRED');
  }
  const cleanDeviceId = deviceId.trim();
  if (cleanDeviceId.length > 100) {
    throw validationError('deviceId', 'INVALID');
  }
  if (!Array.isArray(operations) || operations.length === 0) {
    throw validationError('operations', 'REQUIRED');
  }
  if (operations.length > maxBatch) {
    throw validationError('operations', 'INVALID');
  }
  return { deviceId: cleanDeviceId };
}

export function isOfflineTtlExceeded(
  createdOfflineAt: Date,
  now: Date,
  maxTtlHours: number,
): boolean {
  const ageMs = now.getTime() - createdOfflineAt.getTime();
  return ageMs > maxTtlHours * 3_600_000;
}

export function validateResolutionReason(reason: unknown): string {
  if (typeof reason !== 'string' || !reason.trim()) {
    throw validationError('reason', 'REQUIRED');
  }
  const clean = reason.trim();
  if (clean.length > 500) {
    throw validationError('reason', 'INVALID');
  }
  return clean;
}

export function validateResolutionInput(
  decision: SyncResolutionDecision,
  correctedPayload: unknown,
  reason: unknown,
  operationType: SyncOperationType,
): { reason: string } {
  const cleanReason = validateResolutionReason(reason);
  if (decision === SyncResolutionDecision.CORRECT) {
    if (correctedPayload === undefined || correctedPayload === null) {
      throw validationError('correctedPayload', 'REQUIRED');
    }
    validatePayload(operationType, correctedPayload);
  }
  return { reason: cleanReason };
}

function asRecord(value: unknown, field = 'payload'): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw validationError(field, 'INVALID');
  }
  return value as Record<string, unknown>;
}

function parseBigIntId(value: unknown, field: string): bigint {
  if (typeof value === 'bigint') {
    if (value <= 0n) throw validationError(field, 'INVALID');
    return value;
  }
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return BigInt(value);
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const id = BigInt(value.trim());
    if (id > 0n) return id;
  }
  throw validationError(field, 'INVALID');
}

function parseOptionalBigIntId(value: unknown, field: string): bigint | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  return parseBigIntId(value, field);
}

function parseDecimal(
  value: unknown,
  field: string,
  allowZero: boolean,
): Prisma.Decimal {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw validationError(field, 'INVALID');
  }
  const raw = String(value).trim();
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw validationError(field, 'INVALID');
  }
  const dec = new Prisma.Decimal(raw);
  if (!dec.isFinite() || (allowZero ? dec.lt(0) : dec.lte(0))) {
    throw validationError(field, 'INVALID');
  }
  return dec;
}

function parseDate(value: unknown, field: string): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string' && value.trim()) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  throw validationError(field, 'INVALID');
}

export function parseReceiptPayload(payload: unknown): ReceiptSyncPayload {
  const rec = asRecord(payload);
  const purchaseId = assertValidUuid(rec.purchaseId, 'payload.purchaseId');
  const destLocationId = parseOptionalBigIntId(
    rec.destLocationId,
    'payload.destLocationId',
  );
  if (!Array.isArray(rec.lines) || rec.lines.length === 0) {
    throw validationError('payload.lines', 'REQUIRED');
  }
  const lines: ReceiptSyncLine[] = rec.lines.map((entry, idx) => {
    const line = asRecord(entry, `payload.lines[${idx}]`);
    const productId = parseBigIntId(line.productId, `payload.lines[${idx}].productId`);
    const qty = parseDecimal(line.qty, `payload.lines[${idx}].qty`, false);
    const lineDest = parseOptionalBigIntId(
      line.destLocationId,
      `payload.lines[${idx}].destLocationId`,
    );
    const lotId = parseOptionalBigIntId(line.lotId, `payload.lines[${idx}].lotId`);
    return {
      productId,
      qty: qty.toFixed(3),
      ...(lineDest !== undefined ? { destLocationId: lineDest } : {}),
      ...(lotId !== undefined ? { lotId } : {}),
    };
  });
  return {
    purchaseId,
    ...(destLocationId !== undefined ? { destLocationId } : {}),
    lines,
  };
}

export function parseInventoryCountPayload(
  payload: unknown,
): InventoryCountSyncPayload {
  const rec = asRecord(payload);
  return {
    inventoryCountId: parseOptionalBigIntId(
      rec.inventoryCountId,
      'payload.inventoryCountId',
    ),
    locationId: parseBigIntId(rec.locationId, 'payload.locationId'),
    productId: parseBigIntId(rec.productId, 'payload.productId'),
    countedQty: parseDecimal(rec.countedQty, 'payload.countedQty', true),
    baselineQty: parseDecimal(rec.baselineQty, 'payload.baselineQty', true),
    baselineAt: parseDate(rec.baselineAt, 'payload.baselineAt'),
  };
}

export function parseQuickOrderPayload(payload: unknown): QuickOrderSyncPayload {
  const rec = asRecord(payload);
  const customerId = parseOptionalBigIntId(rec.customerId, 'payload.customerId');
  if (!Array.isArray(rec.lines) || rec.lines.length === 0) {
    throw validationError('payload.lines', 'REQUIRED');
  }
  const lines: QuickOrderSyncLine[] = rec.lines.map((entry, idx) => {
    const line = asRecord(entry, `payload.lines[${idx}]`);
    return {
      productId: parseBigIntId(line.productId, `payload.lines[${idx}].productId`),
      qty: parseDecimal(line.qty, `payload.lines[${idx}].qty`, false),
      expectedPriceUsd: parseDecimal(
        line.expectedPriceUsd,
        `payload.lines[${idx}].expectedPriceUsd`,
        true,
      ),
    };
  });
  return {
    ...(customerId !== undefined ? { customerId } : {}),
    lines,
  };
}

export function validatePayload(
  operationType: SyncOperationType,
  payload: unknown,
): void {
  switch (operationType) {
    case SyncOperationType.RECEIPT:
      parseReceiptPayload(payload);
      return;
    case SyncOperationType.INVENTORY_COUNT:
      parseInventoryCountPayload(payload);
      return;
    case SyncOperationType.QUICK_ORDER:
      parseQuickOrderPayload(payload);
      return;
    default:
      throw validationError('operationType', 'INVALID');
  }
}
