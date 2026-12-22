import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  normalizeTaxId,
  partnerData,
  selfPartnerData,
  typeChangeBlocker,
} from './partners.rules.js';

const sync = (fn: () => unknown) => () => Promise.resolve().then(fn);
const NOW = new Date('2026-12-22T12:00:00Z');

describe('partnerData on create', () => {
  it('normalizes a customer and clears supplier-only defaults', () => {
    expect(
      partnerData(
        {
          taxId: 'j-12.345.678-9',
          name: ' Taller Uno ',
          partnerType: 'customer',
          customerCategory: 'workshop_mechanic',
          email: 'TALLER@Example.com',
          creditLimitUsd: '500.00',
          acceptsMarketingContact: true,
        },
        null,
        NOW,
      ),
    ).toEqual({
      taxId: 'J123456789',
      name: 'Taller Uno',
      partnerType: 'CUSTOMER',
      customerCategory: 'WORKSHOP_MECHANIC',
      email: 'taller@example.com',
      creditLimitUsd: '500.00',
      acceptsMarketingContact: true,
      marketingConsentUpdatedAt: NOW,
    });
  });

  it('a supplier gets no customer fields and keeps its terms', () => {
    expect(
      partnerData(
        {
          taxId: 'J-1234567-0',
          name: 'Repuestos SA',
          partnerType: 'SUPPLIER',
          supplierLeadTimeDays: 7,
        },
        null,
      ),
    ).toMatchObject({
      partnerType: 'SUPPLIER',
      customerCategory: null,
      priceListId: null,
      creditLimitUsd: '0',
      supplierLeadTimeDays: 7,
    });
  });

  it.each([
    [{ name: 'X', partnerType: 'CUSTOMER' }, 'taxId', 'REQUIRED'],
    [{ taxId: 'X123', name: 'X', partnerType: 'CUSTOMER' }, 'taxId', 'INVALID'],
    [{ taxId: 'V12345678', partnerType: 'CUSTOMER' }, 'name', 'REQUIRED'],
    [{ taxId: 'V12345678', name: 'X' }, 'partnerType', 'REQUIRED'],
    [
      { taxId: 'V12345678', name: 'X', partnerType: 'OTHER' },
      'partnerType',
      'INVALID',
    ],
    [
      { taxId: 'V12345678', name: 'X', partnerType: 'CUSTOMER', email: 'nope' },
      'email',
      'INVALID',
    ],
    [
      {
        taxId: 'V12345678',
        name: 'X',
        partnerType: 'CUSTOMER',
        supplierLeadTimeDays: 3,
      },
      'supplierLeadTimeDays',
      'INVALID',
    ],
    [
      {
        taxId: 'J12345678',
        name: 'X',
        partnerType: 'SUPPLIER',
        customerCategory: 'FLEET',
      },
      'customerCategory',
      'INVALID',
    ],
    [
      {
        taxId: 'J12345678',
        name: 'X',
        partnerType: 'SUPPLIER',
        creditLimitUsd: '10',
      },
      'creditLimitUsd',
      'INVALID',
    ],
    [
      {
        taxId: 'J12345678',
        name: 'X',
        partnerType: 'BOTH',
        supplierLeadTimeDays: 400,
      },
      'supplierLeadTimeDays',
      'INVALID',
    ],
    [
      {
        taxId: 'J12345678',
        name: 'X',
        partnerType: 'BOTH',
        creditLimitUsd: '-1',
      },
      'creditLimitUsd',
      'INVALID',
    ],
  ])('refuses %j on %s', async (input, field, reason) => {
    await expectValidationError(
      sync(() => partnerData(input, null))(),
      field,
      reason as 'REQUIRED' | 'INVALID',
    );
  });
});

describe('partnerData on update', () => {
  const customer = {
    partnerType: 'CUSTOMER' as const,
    acceptsMarketingContact: false,
  };

  it('writes only what was sent, and the consent date only when the answer changes', () => {
    expect(partnerData({ phone: '0414' }, customer)).toEqual({ phone: '0414' });
    expect(
      partnerData({ acceptsMarketingContact: false }, customer, NOW),
    ).toEqual({ acceptsMarketingContact: false });
    expect(
      partnerData({ acceptsMarketingContact: true }, customer, NOW),
    ).toEqual({
      acceptsMarketingContact: true,
      marketingConsentUpdatedAt: NOW,
    });
  });

  it('a tax id cannot be cleared', async () => {
    await expectValidationError(
      sync(() => partnerData({ taxId: null }, customer))(),
      'taxId',
      'REQUIRED',
    );
  });

  it('changing the type clears the fields of the side removed', () => {
    expect(partnerData({ partnerType: 'SUPPLIER' }, customer)).toEqual({
      partnerType: 'SUPPLIER',
      customerCategory: null,
      priceListId: null,
      creditLimitUsd: '0',
    });
    expect(
      partnerData(
        { partnerType: 'CUSTOMER' },
        { ...customer, partnerType: 'BOTH' },
      ),
    ).toEqual({
      partnerType: 'CUSTOMER',
      supplierLeadTimeDays: null,
      supplierConditions: null,
    });
  });

  it('a user edits only their contact data on their own record', () => {
    const data = selfPartnerData(
      {
        taxId: 'v-12345678',
        phone: '0412',
        ...({ creditLimitUsd: '9999' } as object),
      },
      customer,
    );
    expect(data).toEqual({ taxId: 'V12345678', phone: '0412' });
  });
});

describe('typeChangeBlocker and normalizeTaxId', () => {
  const none = { sales: 0, purchases: 0, repositionRules: 0, balanceUsd: '0' };

  it('keeps a side while records need it', () => {
    expect(
      typeChangeBlocker('CUSTOMER', 'SUPPLIER', { ...none, sales: 1 }),
    ).toBe('hasSales');
    expect(
      typeChangeBlocker('BOTH', 'SUPPLIER', { ...none, balanceUsd: '10.00' }),
    ).toBe('hasSales');
    expect(
      typeChangeBlocker('SUPPLIER', 'CUSTOMER', { ...none, purchases: 2 }),
    ).toBe('hasPurchases');
    expect(
      typeChangeBlocker('BOTH', 'CUSTOMER', { ...none, repositionRules: 1 }),
    ).toBe('hasPurchases');
    expect(
      typeChangeBlocker('CUSTOMER', 'BOTH', { ...none, sales: 5 }),
    ).toBeNull();
    expect(typeChangeBlocker('CUSTOMER', 'SUPPLIER', none)).toBeNull();
  });

  it('removes separators and upper-cases', () => {
    expect(normalizeTaxId(' j-30.123.456-7 ')).toBe('J301234567');
  });
});
