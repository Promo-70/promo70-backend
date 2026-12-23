import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { ReportsService } from './reports.service.js';
import { FakeReportsRepository } from './testing/fake-reports.repository.js';

describe('ReportsService (AF-06)', () => {
  const period = {
    from: new Date('2026-12-01T00:00:00Z'),
    to: new Date('2026-12-31T23:59:59Z'),
  };
  const saleUuid = '0195a000-0000-7000-8000-000000000c01';

  it('returns empty totals on empty period and keeps confirmed vs cancelled sales separated by currency', async () => {
    const repo = new FakeReportsRepository();
    const service = new ReportsService(repo);

    const empty = await service.salesReport(period);
    expect(empty.totals).toEqual([]);
    expect(empty.cancelledTotals).toEqual([]);
    expect(empty.details).toEqual([]);

    repo.salesData = {
      totals: [
        { currencyCode: 'USD', amount: '200.00' },
        { currencyCode: 'VES', amount: '10000.00' },
      ],
      cancelledTotals: [
        { currencyCode: 'USD', amount: '20.00' },
        { currencyCode: 'VES', amount: '1000.00' },
      ],
      totalCount: 1,
      details: [
        {
          publicId: saleUuid,
          orderNumber: 'VTA-001',
          channel: 'COUNTER',
          status: 'CONFIRMED',
          totalUsd: '200.00',
          totalVes: '10000.00',
          exchangeRateVes: '50.000000',
          confirmedAt: new Date('2026-12-20T12:00:00Z'),
          cancelledAt: null,
          creditNoteCount: 0,
        },
      ],
    };

    const filled = await service.salesReport(period, 0, 10);
    expect(filled.totals).toHaveLength(2);
    expect(filled.cancelledTotals).toHaveLength(2);
    expect(filled.details).toHaveLength(1);
  });

  it('hides stock cost valuation when caller lacks pricing.cost.read (RN-19)', async () => {
    const repo = new FakeReportsRepository();
    repo.stockData = {
      valuationUsd: '500.00',
      totalCount: 1,
      details: [
        {
          productPublicId: 'p-1',
          internalSku: 'SKU-1',
          name: 'Pastilla',
          qtyAvailable: '10.000',
          qtyReserved: '0.000',
          qtyInCustody: '0.000',
          qtyDamaged: '0.000',
          unitCostUsd: '50.00',
          valuationUsd: '500.00',
        },
      ],
    };
    const service = new ReportsService(repo);

    const noCost = await service.stockReport(new Date(), false);
    expect(noCost.totals).toEqual([]);
    expect(noCost.details[0].unitCostUsd).toBeNull();
    expect(noCost.details[0].valuationUsd).toBeNull();

    const withCost = await service.stockReport(new Date(), true);
    expect(withCost.totals).toEqual([{ currencyCode: 'USD', amount: '500.00' }]);
    expect(withCost.details[0].unitCostUsd).toBe('50.00');
  });

  it('returns own FC receipt and rejects foreign customer with FORBIDDEN (RF-06)', async () => {
    const repo = new FakeReportsRepository();
    const now = new Date();
    repo.receipts.set(saleUuid, {
      saleCustomerId: 10n,
      invoice: {
        id: 1n,
        publicId: '0195a000-0000-7000-8000-000000000d01',
        documentNumber: 'FC-000001',
        type: 'FC',
        saleId: 100n,
        partnerId: 10n,
        parentId: null,
        purchaseId: null,
        issueDate: now,
        rateId: 1n,
        warrantyClaimId: null,
        rate: new Prisma.Decimal('50.000000'),
        totalUsd: new Prisma.Decimal('50.00'),
        totalVes: new Prisma.Decimal('2500.00'),
        createdAt: now,
      },
    });
    const service = new ReportsService(repo);

    const own = await service.myReceipt(saleUuid, 10n);
    expect(own.documentNumber).toBe('FC-000001');

    await expect(service.myReceipt(saleUuid, 99n)).rejects.toMatchObject({
      extensions: { code: 'FORBIDDEN' },
    });
  });
});
