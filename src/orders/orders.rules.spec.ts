import { expectValidationError } from '../common/testing/expect-validation-error.js';

const fails = (fn: () => unknown, field: string, reason: string) =>
  expectValidationError(Promise.resolve().then(fn), field, reason);
import { Prisma } from '../generated/prisma/client.js';
import {
  delivery,
  orderChannel,
  paymentFields,
  reservationExpiry,
  usdEquivalent,
} from './orders.rules.js';

const PAYMENT = {
  publicId: '0190b3a0-0000-7000-8000-000000000001',
  orderPublicId: '0190b3a0-0000-7000-8000-000000000002',
  paymentMethodId: 1n,
  referenceNumber: ' 123456 ',
  amountOriginal: '25.50',
  receiptImageUrl: 'https://files.example.test/r.jpg',
};

describe('delivery', () => {
  it('defaults to pickup without address', async () => {
    expect(delivery({ deliveryAddress: 'Calle 1' })).toEqual({
      deliveryType: 'PICKUP',
      deliveryAddress: null,
      authorizedReceiver: null,
    });
  });

  it('a delivery needs the address and the authorized receiver', async () => {
    await fails(
      () => delivery({ deliveryType: 'DELIVERY', authorizedReceiver: 'Ana' }),
      'deliveryAddress',
      'REQUIRED',
    );
    await fails(
      () => delivery({ deliveryType: 'delivery', deliveryAddress: 'Calle 1' }),
      'authorizedReceiver',
      'REQUIRED',
    );
    expect(
      delivery({
        deliveryType: 'delivery',
        deliveryAddress: ' Calle 1 ',
        authorizedReceiver: 'Ana',
      }),
    ).toEqual({
      deliveryType: 'DELIVERY',
      deliveryAddress: 'Calle 1',
      authorizedReceiver: 'Ana',
    });
  });

  it('refuses other types and long texts', async () => {
    await fails(
      () => delivery({ deliveryType: 'DRONE' }),
      'deliveryType',
      'INVALID',
    );
    await fails(
      () => delivery({ authorizedReceiver: 'x'.repeat(151) }),
      'authorizedReceiver',
      'INVALID',
    );
  });
});

describe('orderChannel and reservationExpiry', () => {
  it('accepts WEB (default) and MOBILE only', async () => {
    expect(orderChannel(null)).toBe('WEB');
    expect(orderChannel('mobile')).toBe('MOBILE');
    await fails(() => orderChannel('COUNTER'), 'channel', 'INVALID');
  });

  it('adds the minutes', async () => {
    expect(reservationExpiry(new Date('2026-12-22T10:00:00Z'), 90)).toEqual(
      new Date('2026-12-22T11:30:00Z'),
    );
  });
});

describe('paymentFields', () => {
  it('trims and parses a reported payment', async () => {
    expect(paymentFields(PAYMENT, true)).toMatchObject({
      referenceNumber: '123456',
      amountOriginal: new Prisma.Decimal('25.5'),
    });
  });

  it.each([
    [{ receiptImageUrl: null }, 'receiptImageUrl', 'REQUIRED'],
    [{ receiptImageUrl: 'ftp://x/y' }, 'receiptImageUrl', 'INVALID'],
    [{ referenceNumber: '' }, 'referenceNumber', 'REQUIRED'],
    [{ amountOriginal: '0' }, 'amountOriginal', 'INVALID'],
    [{ amountOriginal: '1.234' }, 'amountOriginal', 'INVALID'],
    [{ amountOriginal: null }, 'amountOriginal', 'REQUIRED'],
    [{ publicId: null }, 'publicId', 'REQUIRED'],
  ] as const)('%# refuses %j', async (change, field, reason) => {
    await fails(
      () => paymentFields({ ...PAYMENT, ...change }, true),
      field,
      reason,
    );
  });

  it('a cash method does not need the reference', async () => {
    expect(
      paymentFields({ ...PAYMENT, referenceNumber: null }, false)
        .referenceNumber,
    ).toBeNull();
  });
});

describe('usdEquivalent', () => {
  it('keeps USD and converts VES with the rate, 2 decimals half up', async () => {
    expect(
      usdEquivalent(
        new Prisma.Decimal('25.50'),
        true,
        new Prisma.Decimal('100'),
      ).toString(),
    ).toBe('25.5');
    expect(
      usdEquivalent(
        new Prisma.Decimal('1000'),
        false,
        new Prisma.Decimal('300'),
      ).toString(),
    ).toBe('3.33');
    expect(
      usdEquivalent(
        new Prisma.Decimal('1001.5'),
        false,
        new Prisma.Decimal('100'),
      ).toString(),
    ).toBe('10.02');
  });
});
