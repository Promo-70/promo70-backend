import { describe, expect, it } from 'vitest';
import type { QuoteCaller } from '../sales/quotes.service.js';
import { OrderStatusService } from './order-status.service.js';
import { FakeOrderStatusRepository } from './testing/fake-order-status.repository.js';

const ID1 = '01937a3c-0000-7000-8000-000000000001';
const ID2 = '01937a3c-0000-7000-8000-000000000002';
const ID3 = '01937a3c-0000-7000-8000-000000000003';

function caller(partnerId: bigint | null): QuoteCaller {
  return {
    actor: { userId: 1n, traceId: 't' },
    partnerId,
    can: () => false,
  };
}

function setup() {
  const repo = new FakeOrderStatusRepository();
  return { repo, service: new OrderStatusService(repo) };
}

const code = (e: unknown) =>
  (e as { extensions?: { code?: string } }).extensions?.code;

describe('OrderStatusService', () => {
  it('shows the customer their own order with its status and lines, without internal data', async () => {
    const { repo, service } = setup();
    repo.add(10n, {
      publicId: ID1,
      lines: [
        {
          productId: 5n,
          internalSku: 'SKU-5',
          name: 'Filtro',
          qty: '2.000',
          unitPriceUsd: '5.00',
          unitPriceVes: '200.00',
          subtotalUsd: '10.00',
          subtotalVes: '400.00',
          taxPct: '0.00',
          taxAmountUsd: '0.00',
          taxAmountVes: '0.00',
        },
      ],
    });
    const view = await service.one(caller(10n), ID1);
    expect(view.status).toBe('RECEIVED');
    expect(view.lines).toHaveLength(1);
    expect(view.paymentStatus).toBe('NONE');
    const keys = Object.keys(view).join(',');
    expect(keys).not.toMatch(/cost|seller|creditOverride|reservation/i);
    expect(Object.keys(view.lines[0]).join(',')).not.toMatch(/cost/i);
  });

  it("answers NOT_FOUND for someone else's order", async () => {
    const { repo, service } = setup();
    repo.add(20n, { publicId: ID1 });
    expect(code(await service.one(caller(10n), ID1).catch((e) => e))).toBe(
      'NOT_FOUND',
    );
  });

  it('rejects a user without a partner record', async () => {
    const { service } = setup();
    expect(code(await service.mine(caller(null)).catch((e) => e))).toBe(
      'CONFLICT',
    );
    expect(code(await service.one(caller(null), ID1).catch((e) => e))).toBe(
      'CONFLICT',
    );
  });

  it('shows a status change with its date on the next query', async () => {
    const { repo, service } = setup();
    const row = repo.add(10n, {
      publicId: ID1,
      confirmedAt: new Date('2026-12-01T12:00:00Z'),
    });
    expect((await service.one(caller(10n), ID1)).timeline).toEqual([
      { status: 'RECEIVED', at: new Date('2026-12-01T12:00:00Z') },
    ]);
    row.fulfillmentStatus = 'SENT';
    row.sentAt = new Date('2026-12-02T09:30:00Z');
    const view = await service.one(caller(10n), ID1);
    expect(view.status).toBe('SENT');
    expect(view.timeline.map((e) => e.status)).toEqual(['RECEIVED', 'SENT']);
    expect(view.sentAt).toEqual(new Date('2026-12-02T09:30:00Z'));
  });

  it('shows the reason of a cancelled order', async () => {
    const { repo, service } = setup();
    repo.add(10n, {
      publicId: ID1,
      status: 'CANCELLED',
      fulfillmentStatus: 'CANCELLED',
      cancelledAt: new Date('2026-12-03T10:00:00Z'),
      cancelReason: 'Sin existencias del proveedor',
    });
    const view = await service.one(caller(10n), ID1);
    expect(view.status).toBe('CANCELLED');
    expect(view.cancelReason).toBe('Sin existencias del proveedor');
    expect(view.timeline.at(-1)?.status).toBe('CANCELLED');
  });

  it('shows the payment status and the rejection reason', async () => {
    const { repo, service } = setup();
    const payment = {
      publicId: ID3,
      status: 'REJECTED' as const,
      amountOriginal: '10.00',
      amountUsdEquivalent: '10.00',
      referenceNumber: '123',
      paymentDate: new Date('2026-12-01T13:00:00Z'),
      rejectionReason: 'Referencia no encontrada',
    };
    repo.add(10n, { publicId: ID1, payments: [payment] });
    let view = await service.one(caller(10n), ID1);
    expect(view.paymentStatus).toBe('REJECTED');
    expect(view.payments[0].rejectionReason).toBe('Referencia no encontrada');
    repo.rows[0].payments.push({
      ...payment,
      publicId: ID2,
      status: 'VERIFIED',
      rejectionReason: null,
    });
    view = await service.one(caller(10n), ID1);
    expect(view.paymentStatus).toBe('VERIFIED');
  });

  it('lists only own orders, newest first, paginated and filtered by status', async () => {
    const { repo, service } = setup();
    repo.add(10n, { publicId: ID1 });
    repo.add(20n, { publicId: ID2 });
    repo.add(10n, { publicId: ID3, fulfillmentStatus: 'DELIVERED' });
    expect((await service.mine(caller(10n))).map((o) => o.publicId)).toEqual([
      ID3,
      ID1,
    ]);
    expect(
      (await service.mine(caller(10n), null, 1, 1)).map((o) => o.publicId),
    ).toEqual([ID1]);
    expect(
      (await service.mine(caller(10n), 'delivered')).map((o) => o.publicId),
    ).toEqual([ID3]);
    expect(await service.count(caller(10n), 'RECEIVED')).toBe(1);
    expect(code(await service.mine(caller(10n), 'LOST').catch((e) => e))).toBe(
      'VAL-001',
    );
  });
});
