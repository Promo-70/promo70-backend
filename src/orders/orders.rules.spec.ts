import { expectValidationError } from '../common/testing/expect-validation-error.js';

const fails = (fn: () => unknown, field: string, reason: string) =>
  expectValidationError(Promise.resolve().then(fn), field, reason);
import { Prisma } from '../generated/prisma/client.js';
import {
  cancelReason,
  canCancel,
  canTransition,
  fulfillmentFilter,
  paymentStatusOf,
  delivery,
  dueDate,
  orderChannel,
  paymentFields,
  receivedAt,
  reservationExpiry,
  termDays,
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

describe('canTransition', () => {
  it('allows RECEIVED to SENT and SENT to DELIVERED', () => {
    expect(canTransition('RECEIVED', 'SENT', 'DELIVERY')).toBe(true);
    expect(canTransition('SENT', 'DELIVERED', 'DELIVERY')).toBe(true);
    expect(canTransition('SENT', 'DELIVERED', 'PICKUP')).toBe(true);
  });

  it('lets a pickup order skip SENT, but not a delivery', () => {
    expect(canTransition('RECEIVED', 'DELIVERED', 'PICKUP')).toBe(true);
    expect(canTransition('RECEIVED', 'DELIVERED', 'DELIVERY')).toBe(false);
  });

  it('never goes back nor leaves DELIVERED or CANCELLED', () => {
    expect(canTransition('SENT', 'RECEIVED', 'DELIVERY')).toBe(false);
    expect(canTransition('DELIVERED', 'SENT', 'DELIVERY')).toBe(false);
    expect(canTransition('CANCELLED', 'SENT', 'PICKUP')).toBe(false);
    expect(canTransition('RECEIVED', 'CANCELLED', 'PICKUP')).toBe(false);
  });
});

describe('receivedAt', () => {
  const now = new Date('2026-12-22T15:00:00Z');
  const sent = new Date('2026-12-20T10:00:00Z');

  it('defaults to now and accepts a date between the shipment and now', () => {
    expect(receivedAt(null, sent, now)).toBe(now);
    const at = new Date('2026-12-21T09:00:00Z');
    expect(receivedAt(at, sent, now)).toBe(at);
    expect(receivedAt(at, null, now)).toBe(at);
  });

  it('rejects the future, before the shipment and invalid dates', async () => {
    await fails(
      () => receivedAt(new Date('2026-12-23T00:00:00Z'), sent, now),
      'receivedAt',
      'INVALID',
    );
    await fails(
      () => receivedAt(new Date('2026-12-19T00:00:00Z'), sent, now),
      'receivedAt',
      'INVALID',
    );
    await fails(
      () => receivedAt(new Date('nope'), sent, now),
      'receivedAt',
      'INVALID',
    );
  });
});

describe('dueDate', () => {
  it('adds the term days to the receipt day in Caracas, without time', () => {
    const at = new Date('2026-12-10T15:30:00Z');
    expect(dueDate(at, 0)).toEqual(new Date('2026-12-10T00:00:00Z'));
    expect(dueDate(at, 7)).toEqual(new Date('2026-12-17T00:00:00Z'));
    expect(dueDate(at, 15)).toEqual(new Date('2026-12-25T00:00:00Z'));
  });

  it('uses the Caracas day near midnight and crosses months and years', () => {
    // 03:00 UTC on 1 January is still 31 December in Caracas.
    const at = new Date('2027-01-01T03:00:00Z');
    expect(dueDate(at, 0)).toEqual(new Date('2026-12-31T00:00:00Z'));
    expect(dueDate(at, 7)).toEqual(new Date('2027-01-07T00:00:00Z'));
  });
});

describe('termDays', () => {
  it('takes the last installment and is null without lines', () => {
    expect(termDays([{ daysDue: 15 }, { daysDue: 30 }, { daysDue: 0 }])).toBe(
      30,
    );
    expect(termDays([{ daysDue: 0 }])).toBe(0);
    expect(termDays([])).toBeNull();
  });
});

describe('fulfillmentFilter', () => {
  it('accepts the four statuses in any case and empty as all', async () => {
    expect(fulfillmentFilter(' sent ')).toBe('SENT');
    expect(fulfillmentFilter('')).toBeNull();
    expect(fulfillmentFilter(null)).toBeNull();
    return fails(() => fulfillmentFilter('LOST'), 'status', 'INVALID');
  });
});

describe('paymentStatusOf', () => {
  it('keeps the most advanced status', () => {
    expect(paymentStatusOf([])).toBe('NONE');
    expect(paymentStatusOf([{ status: 'REJECTED' }])).toBe('REJECTED');
    expect(
      paymentStatusOf([{ status: 'REJECTED' }, { status: 'REPORTED' }]),
    ).toBe('REPORTED');
    expect(
      paymentStatusOf([{ status: 'VERIFIED' }, { status: 'REPORTED' }]),
    ).toBe('VERIFIED');
  });
});

describe('canCancel', () => {
  const open = { status: 'CONFIRMED', fulfillmentStatus: 'RECEIVED' };
  it('cancels a received order whose payments are not verified', () => {
    expect(canCancel(open, [])).toBe('CANCEL');
    expect(canCancel(open, ['REPORTED', 'REJECTED'])).toBe('CANCEL');
  });
  it('refuses a verified payment, a sent or delivered order, and returns a cancelled one', () => {
    expect(canCancel(open, ['REPORTED', 'VERIFIED'])).toBe('PAYMENT_VERIFIED');
    expect(canCancel({ ...open, fulfillmentStatus: 'SENT' }, [])).toBe(
      'NOT_CANCELLABLE',
    );
    expect(canCancel({ ...open, fulfillmentStatus: 'DELIVERED' }, [])).toBe(
      'NOT_CANCELLABLE',
    );
    expect(canCancel({ status: 'QUOTATION', fulfillmentStatus: 'RECEIVED' }, [])).toBe(
      'NOT_CANCELLABLE',
    );
    expect(
      canCancel({ status: 'CANCELLED', fulfillmentStatus: 'CANCELLED' }, [
        'VERIFIED',
      ]),
    ).toBe('ALREADY_CANCELLED');
  });
});

describe('cancelReason', () => {
  it('requires a reason of up to 500 characters', async () => {
    expect(cancelReason('  sin stock ')).toBe('sin stock');
    await fails(() => cancelReason(' '), 'reason', 'REQUIRED');
    await fails(() => cancelReason('x'.repeat(501)), 'reason', 'INVALID');
  });
});
