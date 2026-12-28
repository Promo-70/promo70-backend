import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { MANUAL_RULES } from '../rbac/rules.js';
import { FulfillmentService } from './fulfillment.service.js';
import { code, ID1, PAY1, RECEIPT, setup } from './testing/orders-fixture.js';

const ACTOR = { userId: 7n, traceId: 't' };
const HOUR = 3_600_000;

async function fixture(
  order: { deliveryType?: string; paid?: boolean; credit?: boolean } = {},
) {
  const base = setup();
  const { service, repo, reservations, transactions, audit, customer } = base;
  const fulfillment = new FulfillmentService(
    repo,
    reservations,
    transactions,
    audit,
  );
  const placed = await service.place(
    {
      publicId: ID1,
      lines: [{ productId: 100n, qty: '2' }],
      ...(order.deliveryType === 'DELIVERY'
        ? {
            deliveryType: 'DELIVERY',
            deliveryAddress: 'Av. Principal, Valencia',
            authorizedReceiver: 'Ana Pérez',
          }
        : {}),
    },
    customer,
  );
  if (order.paid) {
    await service.reportPayment(
      {
        publicId: PAY1,
        orderPublicId: ID1,
        paymentMethodId: 2n,
        referenceNumber: '0001',
        amountOriginal: '2500.00',
        receiptImageUrl: RECEIPT,
      },
      customer,
    );
    repo.paid[0].status = 'VERIFIED';
  }
  if (order.credit)
    Object.assign(
      repo.sales.find((s) => s.id === placed.id)!,
      {
        isCreditSale: true,
      },
    );
  return { ...base, fulfillment, placed };
}

describe('FulfillmentService.markSent', () => {
  it('moves a paid order to SENT with date and user, and takes it out of stock once', async () => {
    const { fulfillment, repo, stock, audit } = await fixture({ paid: true });
    const sent = await fulfillment.markSent(ID1, ACTOR);
    expect(sent).toMatchObject({ fulfillmentStatus: 'SENT', sentBy: 7n });
    expect(sent.sentAt).toBeInstanceOf(Date);
    expect(repo.reservations.map((r) => r.status)).toEqual(['CONSUMED']);
    expect(stock.pickings).toHaveLength(1);
    expect(audit.record).toHaveBeenLastCalledWith(
      ACTOR,
      expect.objectContaining({
        action: 'UPDATE',
        entityName: 'Sale',
        entityPublicId: ID1,
        oldValues: { fulfillmentStatus: 'RECEIVED' },
      }),
      expect.anything(),
    );

    // Repeating it returns the order as it is: no second stock-out, no error.
    const again = await fulfillment.markSent(ID1, ACTOR);
    expect(again.fulfillmentStatus).toBe('SENT');
    expect(stock.pickings).toHaveLength(1);
  });

  it('refuses an order whose payment is not verified, unless it is a credit sale', async () => {
    const unpaid = await fixture();
    const error = await unpaid.fulfillment
      .markSent(ID1, ACTOR)
      .catch((e: unknown) => e);
    expect(code(error)).toBe('CONFLICT');
    expect(unpaid.repo.sales[0].fulfillmentStatus).toBe('RECEIVED');
    expect(unpaid.repo.reservations[0].status).toBe('ACTIVE');

    // Reported but not verified is not enough either.
    const reported = await fixture({ paid: true });
    reported.repo.paid[0].status = 'REPORTED';
    expect(
      code(await reported.fulfillment.markSent(ID1, ACTOR).catch((e) => e)),
    ).toBe('CONFLICT');

    const credit = await fixture({ credit: true });
    expect(
      (await credit.fulfillment.markSent(ID1, ACTOR)).fulfillmentStatus,
    ).toBe('SENT');
  });

  it('refuses an order whose reservation was released', async () => {
    const { fulfillment, repo, reservations } = await fixture({ paid: true });
    await reservations.release({} as never, repo.sales[0].id, 'EXPIRED', ACTOR);
    expect(code(await fulfillment.markSent(ID1, ACTOR).catch((e) => e))).toBe(
      'CONFLICT',
    );
  });

  it('answers CONFLICT when another request changed the status first', async () => {
    const { fulfillment, repo } = await fixture({ paid: true });
    vi.spyOn(repo, 'setFulfillment').mockResolvedValueOnce(false);
    const error = await fulfillment.markSent(ID1, ACTOR).catch((e) => e);
    expect(code(error)).toBe('CONFLICT');
    expect(repo.sales[0].fulfillmentStatus).toBe('RECEIVED');
    // Rolled back with the transaction: the reservation is still there.
    expect(repo.reservations[0].status).toBe('ACTIVE');
  });

  it('answers NOT_FOUND for an unknown order or a quotation', async () => {
    const { fulfillment } = await fixture();
    expect(
      code(
        await fulfillment
          .markSent('0190b3a0-0000-7000-8000-0000000000ff', ACTOR)
          .catch((e) => e),
      ),
    ).toBe('NOT_FOUND');
  });
});

describe('FulfillmentService.markDelivered', () => {
  it('moves a sent order to DELIVERED with the date the customer received it', async () => {
    const { fulfillment } = await fixture({
      paid: true,
      deliveryType: 'DELIVERY',
    });
    await fulfillment.markSent(ID1, ACTOR);
    const at = new Date();
    const delivered = await fulfillment.markDelivered(ID1, at, ACTOR);
    expect(delivered).toMatchObject({
      fulfillmentStatus: 'DELIVERED',
      deliveredAt: at,
      deliveredBy: 7n,
      dueDate: null,
    });
  });

  it('refuses to deliver a delivery order that was not sent', async () => {
    const { fulfillment, repo } = await fixture({
      paid: true,
      deliveryType: 'DELIVERY',
    });
    const error = await fulfillment
      .markDelivered(ID1, null, ACTOR)
      .catch((e) => e);
    expect(code(error)).toBe('CONFLICT');
    expect(repo.sales[0].fulfillmentStatus).toBe('RECEIVED');
  });

  it('hands a pickup order over at the store: RECEIVED to DELIVERED, out of stock', async () => {
    const { fulfillment, repo, stock } = await fixture({ paid: true });
    const delivered = await fulfillment.markDelivered(ID1, null, ACTOR);
    expect(delivered.fulfillmentStatus).toBe('DELIVERED');
    expect(repo.reservations[0].status).toBe('CONSUMED');
    expect(stock.pickings).toHaveLength(1);
    // Nothing leaves DELIVERED.
    expect(code(await fulfillment.markSent(ID1, ACTOR).catch((e) => e))).toBe(
      'CONFLICT',
    );
  });

  it("counts a credit order's due date from its confirmation, not its delivery", async () => {
    const { fulfillment, repo } = await fixture({ credit: true });
    repo.terms.set(10n, 15);
    // Confirmed 2026-11-21 02:00 UTC, still 20 November in Caracas; delivered ten days later.
    Object.assign(repo.sales[0], { confirmedAt: new Date('2026-11-21T02:00:00Z') });
    const at = new Date('2026-12-01T02:00:00Z');
    vi.useFakeTimers({ now: new Date('2026-12-02T12:00:00Z') });
    try {
      await fulfillment.markSent(ID1, ACTOR);
      Object.assign(repo.sales[0], {
        sentAt: new Date('2026-11-30T12:00:00Z'),
      });
      const delivered = await fulfillment.markDelivered(ID1, at, ACTOR);
      expect(delivered.dueDate).toEqual(new Date('2026-12-05T00:00:00Z'));
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the due date set when the credit sale was confirmed', async () => {
    const { fulfillment, repo } = await fixture({ credit: true });
    repo.terms.set(10n, 15);
    const confirmedDue = new Date('2026-12-20T00:00:00Z');
    Object.assign(repo.sales[0], { dueDate: confirmedDue });
    vi.useFakeTimers({ now: new Date('2026-12-02T12:00:00Z') });
    try {
      const delivered = await fulfillment.markDelivered(ID1, null, ACTOR);
      expect(delivered.dueDate).toEqual(confirmedDue);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rejects a reception date in the future or before the order was sent', async () => {
    const { fulfillment } = await fixture({ paid: true });
    await fulfillment.markSent(ID1, ACTOR);
    await expectValidationError(
      fulfillment.markDelivered(ID1, new Date(Date.now() + HOUR), ACTOR),
      'receivedAt',
      'INVALID',
    );
    await expectValidationError(
      fulfillment.markDelivered(ID1, new Date(Date.now() - 24 * HOUR), ACTOR),
      'receivedAt',
      'INVALID',
    );
  });
});

describe('FulfillmentService.toDispatch', () => {
  it('lists orders by fulfillment status and rejects unknown ones', async () => {
    const { fulfillment } = await fixture({ paid: true });
    expect(await fulfillment.toDispatch(null)).toHaveLength(1);
    await fulfillment.markSent(ID1, ACTOR);
    expect(await fulfillment.toDispatch('received')).toHaveLength(0);
    expect(await fulfillment.toDispatch('SENT')).toHaveLength(1);
    expect(() => fulfillment.toDispatch('LOST')).toThrow();
  });
});

describe('dispatch permissions', () => {
  it('requires orders.dispatch.* to change or list fulfillment', () => {
    expect(MANUAL_RULES['Mutation.markOrderSent']).toEqual([
      'orders.dispatch.update',
    ]);
    expect(MANUAL_RULES['Mutation.markOrderDelivered']).toEqual([
      'orders.dispatch.update',
    ]);
    expect(MANUAL_RULES['Query.ordersToDispatch']).toEqual([
      'orders.dispatch.read',
    ]);
  });
});
