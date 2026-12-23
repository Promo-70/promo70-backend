import { GraphQLError } from 'graphql';
import { vi } from 'vitest';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import {
  CancellationService,
  CUSTOMER_CANCEL_REASON,
  PAYMENT_CANCEL_REASON,
} from './cancellation.service.js';
import { code, field, ID1, PAY1, RECEIPT, setup } from './testing/orders-fixture.js';

const STAFF = { userId: 3n, traceId: 't' };

async function fixture(contact?: { phone: string; email: string }) {
  const base = setup();
  const { service, repo, reservations, transactions, audit, customer } = base;
  const parameters = {
    get: vi.fn(() =>
      contact
        ? Promise.resolve({ ...contact, address: 'Caracas' })
        : Promise.reject(
            new GraphQLError('missing', {
              extensions: { code: 'NOT_FOUND', details: { field: 'key' } },
            }),
          ),
    ),
  } as unknown as SystemParameterService;
  const cancellation = new CancellationService(
    repo,
    reservations,
    parameters,
    transactions,
    audit,
  );
  await service.place(
    { publicId: ID1, lines: [{ productId: 100n, qty: '2' }] },
    customer,
  );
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
  return { ...base, cancellation, parameters };
}

describe('CancellationService', () => {
  it('the customer cancels with a reported payment: reservation released, payment rejected, audited', async () => {
    const { cancellation, repo, customer, reserved, audit } = await fixture();
    expect(reserved()).toEqual(['2', '0', '0']);
    const sale = await cancellation.byCustomer(ID1, customer);
    expect(sale).toMatchObject({
      status: 'CANCELLED',
      fulfillmentStatus: 'CANCELLED',
      cancelReason: CUSTOMER_CANCEL_REASON,
      cancelledBy: 1n,
    });
    expect(sale.cancelledAt).toBeInstanceOf(Date);
    expect(reserved()).toEqual(['0', '0', '0']);
    expect(repo.reservations.map((r) => [r.status, r.releaseReason])).toEqual([
      ['RELEASED', 'ORDER_CANCELLED'],
    ]);
    expect(repo.paid[0]).toMatchObject({
      status: 'REJECTED',
      rejectionReason: PAYMENT_CANCEL_REASON,
    });
    expect(audit.record).toHaveBeenLastCalledWith(
      customer.actor,
      expect.objectContaining({
        action: 'CANCEL',
        entityName: 'Sale',
        entityPublicId: ID1,
        reason: CUSTOMER_CANCEL_REASON,
      }),
      expect.anything(),
    );
  });

  it('repeating the cancellation returns the order without releasing twice', async () => {
    const { cancellation, customer, audit, reserved } = await fixture();
    await cancellation.byCustomer(ID1, customer);
    const calls = audit.record.mock.calls.length;
    const again = await cancellation.byCustomer(ID1, customer);
    expect(again.status).toBe('CANCELLED');
    expect(audit.record.mock.calls.length).toBe(calls);
    expect(reserved()).toEqual(['0', '0', '0']);
  });

  it('a verified payment stops the customer and points to the business contact', async () => {
    const { cancellation, repo, customer, reserved } = await fixture({
      phone: '0212-5550000',
      email: 'ventas@example.test',
    });
    repo.paid[0].status = 'VERIFIED';
    const error = await cancellation.byCustomer(ID1, customer).catch((e) => e);
    expect(code(error)).toBe('CONFLICT');
    expect(error.extensions.details).toMatchObject({ field: 'publicId' });
    expect(repo.sales[0].status).toBe('CONFIRMED');
    expect(reserved()).toEqual(['2', '0', '0']);
  });

  it("someone else's order answers NOT_FOUND", async () => {
    const { cancellation, other, repo } = await fixture();
    expect(code(await cancellation.byCustomer(ID1, other).catch((e) => e))).toBe(
      'NOT_FOUND',
    );
    expect(repo.sales[0].status).toBe('CONFIRMED');
  });

  it('the business needs a reason, and then the customer sees it', async () => {
    const { cancellation, repo } = await fixture();
    const missing = await cancellation
      .byBusiness(ID1, '   ', STAFF)
      .catch((e) => e);
    expect(code(missing)).toBe('VAL-001');
    expect(field(missing)).toBe('reason');
    expect(repo.sales[0].status).toBe('CONFIRMED');

    const sale = await cancellation.byBusiness(
      ID1,
      ' Sin existencias del proveedor ',
      STAFF,
    );
    expect(sale).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'Sin existencias del proveedor',
      cancelledBy: 3n,
    });
  });

  it('a sent order is not cancelled here', async () => {
    const { cancellation, repo, customer } = await fixture();
    repo.sales[0].fulfillmentStatus = 'SENT';
    expect(
      code(await cancellation.byCustomer(ID1, customer).catch((e) => e)),
    ).toBe('CONFLICT');
    expect(
      code(await cancellation.byBusiness(ID1, 'motivo', STAFF).catch((e) => e)),
    ).toBe('CONFLICT');
  });

  it('a failure half-way leaves the order, reservation and payment as they were', async () => {
    const { cancellation, repo, customer, reserved, audit } = await fixture();
    audit.record.mockImplementationOnce(() =>
      Promise.reject(new Error('audit down')),
    );
    await expect(cancellation.byCustomer(ID1, customer)).rejects.toThrow();
    expect(repo.sales[0].status).toBe('CONFIRMED');
    expect(repo.reservations[0].status).toBe('ACTIVE');
    expect(repo.paid[0].status).toBe('REPORTED');
    expect(reserved()).toEqual(['2', '0', '0']);
  });
});
