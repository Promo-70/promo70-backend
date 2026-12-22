import {
  decimal,
  optionalText,
  present,
  requiredText,
} from '../common/input.js';
import { validationError } from '../common/validation-error.js';
import type {
  CustomerCategory,
  PartnerType,
} from '../graphql/generated/enums.js';

/**
 * Validation of partner input, without database access (GC-04). A partner is a customer, a supplier
 * or both (`partnerType`):
 * - customer fields: customerCategory, priceListId, creditLimitUsd (and the balance the sales build);
 * - supplier fields: supplierLeadTimeDays, supplierConditions;
 * - shared: tax id, name, contact data, paymentTermId, marketing consent, isActive.
 * Fields of the side the partner does not have are refused when sent and cleared when the type changes.
 */

export const PARTNER_TYPES = [
  'CUSTOMER',
  'SUPPLIER',
  'BOTH',
] as const satisfies readonly PartnerType[];
export const CUSTOMER_CATEGORIES = [
  'PARTICULAR',
  'WORKSHOP_MECHANIC',
  'FLEET',
] as const satisfies readonly CustomerCategory[];

const MONEY = { scale: 2, precision: 18, min: 0 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** RIF or cédula: V, E, J, P or G followed by 5 to 10 digits, stored without separators (J123456789). */
const TAX_ID = /^[VEJPG]\d{5,10}$/;

export const isCustomer = (type: string) =>
  type === 'CUSTOMER' || type === 'BOTH';
export const isSupplier = (type: string) =>
  type === 'SUPPLIER' || type === 'BOTH';

export interface PartnerInput {
  taxId?: string | null;
  name?: string | null;
  partnerType?: string | null;
  customerCategory?: string | null;
  priceListId?: bigint | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  creditLimitUsd?: string | null;
  paymentTermId?: bigint | null;
  supplierLeadTimeDays?: number | null;
  supplierConditions?: string | null;
  acceptsMarketingContact?: boolean | null;
  isActive?: boolean | null;
}

/** The current values the update rules need. */
export interface PartnerState {
  partnerType: PartnerType;
  acceptsMarketingContact: boolean;
}

export interface PartnerData {
  taxId?: string;
  name?: string;
  partnerType?: PartnerType;
  customerCategory?: CustomerCategory | null;
  priceListId?: bigint | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  creditLimitUsd?: string;
  paymentTermId?: bigint | null;
  supplierLeadTimeDays?: number | null;
  supplierConditions?: string | null;
  acceptsMarketingContact?: boolean;
  marketingConsentUpdatedAt?: Date;
  isActive?: boolean;
}

/** Fields that change the money a customer may owe or the prices they get: they need partners.credit.update. */
export const CREDIT_FIELDS = [
  'creditLimitUsd',
  'paymentTermId',
  'priceListId',
] as const;

export function normalizeTaxId(value: string): string {
  return value.replace(/[\s.\-]/g, '').toUpperCase();
}

/** Required on create; on update, undefined leaves it and null or blank is REQUIRED (it cannot be cleared). */
function taxId(
  value: string | null | undefined,
  create: boolean,
): string | undefined {
  if (value === undefined) {
    if (create) throw validationError('taxId', 'REQUIRED');
    return undefined;
  }
  const text = normalizeTaxId(value ?? '');
  if (!text) throw validationError('taxId', 'REQUIRED');
  if (!TAX_ID.test(text)) throw validationError('taxId', 'INVALID');
  return text;
}

function email(value: string | null | undefined): string | null | undefined {
  const text = optionalText('email', value, 150);
  if (text && !EMAIL.test(text)) throw validationError('email', 'INVALID');
  return text?.toLowerCase() ?? text;
}

function choice<T extends string>(
  field: string,
  value: string | null | undefined,
  allowed: readonly T[],
): T | undefined {
  if (value === undefined) return undefined;
  const v = (value ?? '').trim().toUpperCase();
  if (!(allowed as readonly string[]).includes(v))
    throw validationError(field, v ? 'INVALID' : 'REQUIRED');
  return v as T;
}

/**
 * Columns to write for a create (`current` null) or an update. Staff create partners with a tax id;
 * the record made for a new user has none until it is completed.
 */
export function partnerData(
  input: PartnerInput,
  current: PartnerState | null,
  now = new Date(),
): PartnerData {
  const create = current === null;
  const type = choice('partnerType', input.partnerType, PARTNER_TYPES);
  if (create && !type) throw validationError('partnerType', 'REQUIRED');
  const finalType = type ?? current!.partnerType;

  const data: PartnerData = {
    taxId: taxId(input.taxId, create),
    name: (() => {
      const v = present('name', input.name, create);
      return v === undefined ? undefined : requiredText('name', v, 200);
    })(),
    partnerType: type,
    email: email(input.email),
    phone: optionalText('phone', input.phone, 50),
    address: optionalText('address', input.address, 500),
    paymentTermId: input.paymentTermId,
  };
  if (input.isActive === null) throw validationError('isActive', 'REQUIRED');
  if (input.isActive !== undefined) data.isActive = input.isActive;

  // Customer side.
  const category =
    input.customerCategory === null
      ? null
      : choice('customerCategory', input.customerCategory, CUSTOMER_CATEGORIES);
  const credit =
    input.creditLimitUsd === undefined
      ? undefined
      : input.creditLimitUsd === null
        ? '0'
        : decimal('creditLimitUsd', input.creditLimitUsd, MONEY);
  if (isCustomer(finalType)) {
    data.customerCategory = category;
    data.priceListId = input.priceListId;
    data.creditLimitUsd = credit;
  } else {
    if (category) throw validationError('customerCategory', 'INVALID');
    if (input.priceListId != null)
      throw validationError('priceListId', 'INVALID');
    if (credit !== undefined && Number(credit) !== 0)
      throw validationError('creditLimitUsd', 'INVALID');
    if (create || (type && isCustomer(current!.partnerType))) {
      data.customerCategory = null;
      data.priceListId = null;
      data.creditLimitUsd = '0';
    }
  }

  // Supplier side.
  const lead = input.supplierLeadTimeDays;
  if (lead != null && (!Number.isInteger(lead) || lead < 0 || lead > 365))
    throw validationError('supplierLeadTimeDays', 'INVALID');
  const conditions = optionalText(
    'supplierConditions',
    input.supplierConditions,
    2000,
  );
  if (isSupplier(finalType)) {
    data.supplierLeadTimeDays = lead;
    data.supplierConditions = conditions;
  } else {
    if (lead != null) throw validationError('supplierLeadTimeDays', 'INVALID');
    if (conditions) throw validationError('supplierConditions', 'INVALID');
    if (!create && type && isSupplier(current!.partnerType)) {
      data.supplierLeadTimeDays = null;
      data.supplierConditions = null;
    }
  }

  // Marketing consent: its date moves only when the answer changes.
  if (input.acceptsMarketingContact === null)
    throw validationError('acceptsMarketingContact', 'REQUIRED');
  if (input.acceptsMarketingContact !== undefined) {
    data.acceptsMarketingContact = input.acceptsMarketingContact;
    if (
      create
        ? input.acceptsMarketingContact
        : input.acceptsMarketingContact !== current!.acceptsMarketingContact
    )
      data.marketingConsentUpdatedAt = now;
  }

  return Object.fromEntries(
    Object.entries(data).filter(([, v]) => v !== undefined),
  ) as PartnerData;
}

/** Fields a user may change on their own partner record. */
export type SelfPartnerInput = Pick<
  PartnerInput,
  'taxId' | 'name' | 'email' | 'phone' | 'address' | 'acceptsMarketingContact'
>;

export function selfPartnerData(
  input: SelfPartnerInput,
  current: PartnerState,
  now = new Date(),
): PartnerData {
  const {
    taxId: tax,
    name,
    email: mail,
    phone,
    address,
    acceptsMarketingContact,
  } = input;
  return partnerData(
    { taxId: tax, name, email: mail, phone, address, acceptsMarketingContact },
    current,
    now,
  );
}

/** Why a type change is refused: the records that need the side being removed. */
export function typeChangeBlocker(
  from: PartnerType,
  to: PartnerType,
  usage: {
    sales: number;
    purchases: number;
    repositionRules: number;
    balanceUsd: string;
  },
): 'hasSales' | 'hasPurchases' | null {
  if (
    isCustomer(from) &&
    !isCustomer(to) &&
    (usage.sales > 0 || Number(usage.balanceUsd) !== 0)
  )
    return 'hasSales';
  if (
    isSupplier(from) &&
    !isSupplier(to) &&
    (usage.purchases > 0 || usage.repositionRules > 0)
  )
    return 'hasPurchases';
  return null;
}
