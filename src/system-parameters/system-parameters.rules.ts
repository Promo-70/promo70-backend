import { Prisma } from '../generated/prisma/client.js';
import { validationError } from '../common/validation-error.js';

/**
 * Business parameters the API knows (PL-17). Keys are not created from the API: only these exist.
 * Seed defaults and maximums are provisional until the business confirms them.
 */
export const PARAMETER_KEYS = [
  'QUOTE_VALIDITY_DAYS',
  'RESERVATION_TTL_MINUTES',
  'CASH_DIFF_TOLERANCE_USD',
  'CASH_DIFF_TOLERANCE_VES',
  'BUSINESS_CONTACT_INFO',
  'OFFLINE_MAX_TTL_HOURS',
  'PURCHASE_APPROVAL_LIMIT_USD',
  'IMPORT_MAX_ROWS',
  'COSTING_METHOD',
] as const;
export type ParameterKey = (typeof PARAMETER_KEYS)[number];

/** How stock leaving is costed: running weighted average, or first in first out over the cost layers. */
export const COSTING_METHODS = ['AVERAGE', 'FIFO'] as const;
export type CostingMethod = (typeof COSTING_METHODS)[number];

export interface BusinessContactInfo {
  phone: string;
  email: string;
  address: string;
}

/** Typed value of each key, as get() returns it. */
export interface ParameterValues {
  QUOTE_VALIDITY_DAYS: number;
  RESERVATION_TTL_MINUTES: number;
  CASH_DIFF_TOLERANCE_USD: Prisma.Decimal;
  CASH_DIFF_TOLERANCE_VES: Prisma.Decimal;
  BUSINESS_CONTACT_INFO: BusinessContactInfo;
  OFFLINE_MAX_TTL_HOURS: number;
  PURCHASE_APPROVAL_LIMIT_USD: Prisma.Decimal;
  IMPORT_MAX_ROWS: number;
  COSTING_METHOD: CostingMethod;
}

export type DataType = 'INT' | 'DECIMAL' | 'JSON' | 'STRING';

interface Definition<K extends ParameterKey> {
  dataType: DataType;
  description: string;
  /** Seed value when the key is missing */
  initial: string;
  /** Validates the text sent and returns the typed value (VAL-001 on field "value" otherwise) */
  parse(raw: string): ParameterValues[K];
}

const invalid = () => validationError('value', 'INVALID');

function integer(min: number, max: number) {
  return (raw: string): number => {
    if (!/^\d+$/.test(raw)) throw invalid();
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < min || value > max)
      throw invalid();
    return value;
  };
}

function money(raw: string): Prisma.Decimal {
  if (!/^\d{1,16}(\.\d{1,2})?$/.test(raw)) throw invalid();
  return new Prisma.Decimal(raw);
}

function costingMethod(raw: string): CostingMethod {
  const value = raw.trim().toUpperCase();
  if (!(COSTING_METHODS as readonly string[]).includes(value)) throw invalid();
  return value as CostingMethod;
}

function contact(raw: string): BusinessContactInfo {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw invalid();
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw invalid();
  const { phone, email, address } = value as Record<string, unknown>;
  for (const field of [phone, email, address]) {
    if (typeof field !== 'string' || !field.trim() || field.length > 300)
      throw invalid();
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email as string)) throw invalid();
  return {
    phone: (phone as string).trim(),
    email: (email as string).trim(),
    address: (address as string).trim(),
  };
}

export const PARAMETERS: { [K in ParameterKey]: Definition<K> } = {
  QUOTE_VALIDITY_DAYS: {
    dataType: 'INT',
    description: 'Días de vigencia de una cotización (1 a 365)',
    initial: '15',
    parse: integer(1, 365),
  },
  RESERVATION_TTL_MINUTES: {
    dataType: 'INT',
    description:
      'Minutos que dura una reserva de existencias (1 a 10080, una semana)',
    initial: '60',
    parse: integer(1, 10_080),
  },
  CASH_DIFF_TOLERANCE_USD: {
    dataType: 'DECIMAL',
    description: 'Diferencia aceptada en USD al cerrar la caja (RN-20)',
    initial: '1.00',
    parse: money,
  },
  CASH_DIFF_TOLERANCE_VES: {
    dataType: 'DECIMAL',
    description: 'Diferencia aceptada en VES al cerrar la caja (RN-20)',
    initial: '50.00',
    parse: money,
  },
  BUSINESS_CONTACT_INFO: {
    dataType: 'JSON',
    description: 'Contacto del negocio: {"phone", "email", "address"}',
    initial: JSON.stringify({
      phone: 'Por definir',
      email: 'contacto@karsys.local',
      address: 'Por definir',
    }),
    parse: contact,
  },
  OFFLINE_MAX_TTL_HOURS: {
    dataType: 'INT',
    description:
      'Horas máximas que la app móvil trabaja sin conexión (1 a 720)',
    initial: '72',
    parse: integer(1, 720),
  },
  PURCHASE_APPROVAL_LIMIT_USD: {
    dataType: 'DECIMAL',
    description:
      'Monto máximo en USD de una orden de compra que aprueba quien tiene purchasing.order.approve; por encima exige purchasing.order.approve.unlimited. 0 = sin límite',
    initial: '0.00',
    parse: money,
  },
  IMPORT_MAX_ROWS: {
    dataType: 'INT',
    description: 'Máximo de filas de datos por archivo de importación (PL-19), de 1 a 50000',
    initial: '5000',
    parse: integer(1, 50_000),
  },
  COSTING_METHOD: {
    dataType: 'STRING',
    description:
      'Costeo de las salidas de inventario: AVERAGE (promedio ponderado, recalculado en cada entrada) o FIFO (primeras entradas, primeras salidas, por capas de costo). Aplica a los movimientos nuevos',
    initial: 'AVERAGE',
    parse: costingMethod,
  },
};

export function isParameterKey(key: string): key is ParameterKey {
  return (PARAMETER_KEYS as readonly string[]).includes(key);
}

/** A key of the catalog (VAL-001 on "key" otherwise). */
export function parameterKey(raw: string | null | undefined): ParameterKey {
  const key = raw?.trim().toUpperCase();
  if (!key) throw validationError('key', 'REQUIRED');
  if (!isParameterKey(key)) throw validationError('key', 'INVALID');
  return key;
}

/** Validates a new value: returns the text to store (normalized) and the typed value. */
export function parameterValue<K extends ParameterKey>(
  key: K,
  raw: string | null | undefined,
): { stored: string; value: ParameterValues[K] } {
  const text = raw?.trim();
  if (!text) throw validationError('value', 'REQUIRED');
  const value = PARAMETERS[key].parse(text);
  const stored =
    PARAMETERS[key].dataType === 'JSON'
      ? JSON.stringify(value)
      : value instanceof Prisma.Decimal
        ? value.toFixed(2)
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value);
  return { stored, value };
}

/** Reason for the change, required (RF-04). */
export function changeReason(raw: string | null | undefined): string {
  const text = raw?.trim();
  if (!text) throw validationError('reason', 'REQUIRED');
  if (text.length > 500) throw validationError('reason', 'INVALID');
  return text;
}
