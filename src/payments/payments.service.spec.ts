import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import type { RateService } from '../pricing/rate.service.js';
import type { PaymentNotifier } from './payment-notifier.js';
import { PaymentsService } from './payments.service.js';
import { FakePaymentsRepository } from './testing/fake-payments.repository.js';

describe('PaymentsService (AF-02)', () => {
  const actor1: AuditActor = { userId: 1n, traceId: 't-1' };
  const actor2: AuditActor = { userId: 2n, traceId: 't-2' };
  const caller1 = { actor: actor1, partnerId: 10n };
  const caller2 = { actor: actor2, partnerId: 20n };

  const saleUuid = '0195a000-0000-7000-8000-000000000501';
  const cashSaleUuid = '0195a000-0000-7000-8000-000000000502';
  const payUuid1 = '0195a000-0000-7000-8000-000000000601';
  const payUuid2 = '0195a000-0000-7000-8000-000000000602';

  function makeService(
    notifierOverride?: PaymentNotifier,
    ratesOverride?: Partial<RateService>,
  ) {
    const repo = new FakePaymentsRepository();
    repo.seedSale({
      id: 100n,
      publicId: saleUuid,
      orderNumber: 'ORD-0001',
      customerId: 10n,
      isCreditSale: true,
      status: 'CONFIRMED',
      totalUsd: new Prisma.Decimal('100.00'),
      balanceDueUsd: new Prisma.Decimal('100.00'),
      dueDate: new Date('2027-01-05T00:00:00Z'),
      confirmedAt: new Date('2026-12-20T12:00:00Z'),
    });
    repo.seedSale({
      id: 101n,
      publicId: cashSaleUuid,
      orderNumber: 'ORD-0002',
      customerId: 10n,
      isCreditSale: false,
      status: 'CONFIRMED',
      totalUsd: new Prisma.Decimal('50.00'),
      balanceDueUsd: new Prisma.Decimal('0.00'),
      dueDate: null,
      confirmedAt: new Date('2026-12-20T12:00:00Z'),
    });
    repo.seedMethod({
      id: 1n,
      code: 'PAGO_MOVIL',
      currencyId: 2n,
      requiresReference: true,
      isActive: true,
      inBaseCurrency: false,
    });
    repo.seedMethod({
      id: 2n,
      code: 'CASH_USD',
      currencyId: 1n,
      requiresReference: false,
      isActive: true,
      inBaseCurrency: true,
    });

    const rates = {
      at: vi.fn(async () => ({
        id: 5n,
        rateValue: new Prisma.Decimal('50.000000'),
      })),
      list: vi.fn(async () => []),
      ...ratesOverride,
    } as unknown as RateService;
    const transactions = {
      run: vi.fn(async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> =>
        fn({} as Tx),
      ),
    } as unknown as TransactionService;
    const audits: Array<{ actor: AuditActor; entry: AuditEntry }> = [];
    const audit: AuditRecorder = {
      record: vi.fn(async (a, e) => {
        audits.push({ actor: a, entry: e });
      }),
    };
    const notifier: PaymentNotifier = notifierOverride ?? {
      paymentReported: vi.fn(async () => undefined),
    };

    const settings: Record<string, string> = {
      RECEIPT_IMAGE_HOSTS: 'cdn.example.test',
      STORAGE_ENDPOINT: 'http://minio:9000',
      STORAGE_PUBLIC_ENDPOINT: 'https://files.example.test',
    };
    const config = {
      get: vi.fn((key: string) => settings[key]),
    } as unknown as ConfigService;

    const service = new PaymentsService(
      repo,
      rates,
      transactions,
      audit,
      notifier,
      config,
    );
    service.now = () => new Date('2026-12-23T12:00:00Z');
    return { service, repo, audits, notifier };
  }

  it('lists customer credit orders with verifiedPaidUsd and isOverdue', async () => {
    const { service } = makeService();
    const list = await service.myCreditAccount(caller1, 0, 20);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      publicId: saleUuid,
      totalUsd: '100.00',
      verifiedPaidUsd: '0.00',
      balanceDueUsd: '100.00',
      isOverdue: false,
    });
  });

  it('reports a VES payment in REPORTED status without changing balance, idempotent by publicId', async () => {
    const { service, repo, audits, notifier } = makeService();
    const input = {
      publicId: payUuid1,
      salePublicId: saleUuid,
      paymentMethodCode: 'PAGO_MOVIL',
      amountOriginal: '2500.00',
      referenceNumber: 'PM-998877',
      description: 'Abono parcial pago móvil',
      paymentDate: new Date('2026-12-23T11:00:00Z'),
    };

    const first = await service.reportCreditPayment(input, caller1);
    expect(first.status).toBe('REPORTED');
    expect(first.amountUsdEquivalent.toFixed(2)).toBe('50.00');
    // Balance MUST NOT change on report (RF-03)
    expect(repo.sales.get(saleUuid)?.balanceDueUsd.toFixed(2)).toBe('100.00');
    expect(audits).toHaveLength(1);
    expect(notifier.paymentReported).toHaveBeenCalledTimes(1);

    // Retry with same publicId returns existing without duplicating or re-notifying
    const retry = await service.reportCreditPayment(input, caller1);
    expect(retry.id).toBe(first.id);
    expect(repo.payments.size).toBe(1);
    expect(notifier.paymentReported).toHaveBeenCalledTimes(1);

    // Same publicId with different amount -> CONFLICT (idempotencyMismatch)
    await expect(
      service.reportCreditPayment(
        { ...input, amountOriginal: '1000.00' },
        caller1,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
  });

  it('requires reference for electronic methods, allows missing reference for CASH_USD', async () => {
    const { service } = makeService();
    await expect(
      service.reportCreditPayment(
        {
          publicId: payUuid1,
          salePublicId: saleUuid,
          paymentMethodCode: 'PAGO_MOVIL',
          amountOriginal: '500.00',
          description: 'Sin referencia',
          paymentDate: new Date('2026-12-23T11:00:00Z'),
        },
        caller1,
      ),
    ).rejects.toMatchObject({
      extensions: {
        code: 'VAL-001',
        details: { field: 'referenceNumber', reason: 'REQUIRED' },
      },
    });

    const cash = await service.reportCreditPayment(
      {
        publicId: payUuid2,
        salePublicId: saleUuid,
        paymentMethodCode: 'CASH_USD',
        amountOriginal: '20.00',
        description: 'Efectivo en caja',
        paymentDate: new Date('2026-12-23T11:00:00Z'),
      },
      caller1,
    );
    expect(cash.referenceNumber).toBeNull();
    expect(cash.status).toBe('REPORTED');
  });

  it('rejects foreign orders with NOT_FOUND, non-credit orders with CONFLICT, and amount > balance with CONFLICT', async () => {
    const { service } = makeService();
    await expect(
      service.reportCreditPayment(
        {
          publicId: payUuid1,
          salePublicId: saleUuid,
          paymentMethodCode: 'CASH_USD',
          amountOriginal: '10.00',
          description: 'Orden ajena',
          paymentDate: new Date('2026-12-23T11:00:00Z'),
        },
        caller2,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });

    await expect(
      service.reportCreditPayment(
        {
          publicId: payUuid1,
          salePublicId: cashSaleUuid,
          paymentMethodCode: 'CASH_USD',
          amountOriginal: '10.00',
          description: 'No es a crédito',
          paymentDate: new Date('2026-12-23T11:00:00Z'),
        },
        caller1,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    await expect(
      service.reportCreditPayment(
        {
          publicId: payUuid1,
          salePublicId: saleUuid,
          paymentMethodCode: 'CASH_USD',
          amountOriginal: '150.00',
          description: 'Excede el saldo',
          paymentDate: new Date('2026-12-23T11:00:00Z'),
        },
        caller1,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
  });

  it('flags duplicate reference as a warning without rejecting and tolerates notifier failure', async () => {
    const failingNotifier: PaymentNotifier = {
      paymentReported: vi.fn(async () => {
        throw new Error('FCM down');
      }),
    };
    const { service, audits } = makeService(failingNotifier);
    const base = {
      salePublicId: saleUuid,
      paymentMethodCode: 'PAGO_MOVIL',
      amountOriginal: '500.00',
      referenceNumber: 'DUP-001',
      description: 'Pago 1',
      paymentDate: new Date('2026-12-23T11:00:00Z'),
    };
    await service.reportCreditPayment({ ...base, publicId: payUuid1 }, caller1);
    const second = await service.reportCreditPayment(
      { ...base, publicId: payUuid2, description: 'Pago 2 misma ref' },
      caller1,
    );
    expect(second.status).toBe('REPORTED');
    expect(
      (audits[1].entry.newValues as Record<string, unknown>)
        .duplicateReferenceWarning,
    ).toBe(true);
  });

  const base = {
    salePublicId: saleUuid,
    paymentMethodCode: 'CASH_USD',
    description: 'Abono',
    paymentDate: new Date('2026-12-23T11:00:00Z'),
  };

  it('links the payment to the indicated order at report time (provisional PaymentPartial)', async () => {
    const { service, repo } = makeService();
    const payment = await service.reportCreditPayment(
      { ...base, publicId: payUuid1, amountOriginal: '30.00' },
      caller1,
    );
    expect([...repo.partials.values()]).toEqual([
      expect.objectContaining({
        paymentId: payment.id,
        saleId: 100n,
        amountAppliedUsd: '30.00',
      }),
    ]);
  });

  it('treats a retry for another order or another payment date as a different request (CONFLICT)', async () => {
    const { service, repo } = makeService();
    repo.seedSale({
      ...repo.sales.get(saleUuid)!,
      id: 102n,
      publicId: '0195a000-0000-7000-8000-000000000503',
      orderNumber: 'ORD-0003',
    });
    const input = { ...base, publicId: payUuid1, amountOriginal: '30.00' };
    await service.reportCreditPayment(input, caller1);
    await expect(
      service.reportCreditPayment(
        { ...input, salePublicId: '0195a000-0000-7000-8000-000000000503' },
        caller1,
      ),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'publicId' } },
    });
    await expect(
      service.reportCreditPayment(
        { ...input, paymentDate: new Date('2026-12-22T11:00:00Z') },
        caller1,
      ),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'publicId' } },
    });
  });

  it('refuses a report above the balance minus the payments still waiting for verification', async () => {
    const { service, repo } = makeService();
    await service.reportCreditPayment(
      { ...base, publicId: payUuid1, amountOriginal: '60.00' },
      caller1,
    );
    await expect(
      service.reportCreditPayment(
        { ...base, publicId: payUuid2, amountOriginal: '50.00' },
        caller1,
      ),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'amountOriginal' } },
    });
    expect(repo.lockedSaleIds).toContain(100n);
    const fits = await service.reportCreditPayment(
      { ...base, publicId: payUuid2, amountOriginal: '40.00' },
      caller1,
    );
    expect(fits.status).toBe('REPORTED');
  });

  it('reports a USD payment without a rate in force at its date; a VES one needs it', async () => {
    const newest = { id: 9n, rateValue: new Prisma.Decimal('60.000000') };
    const { service } = makeService(undefined, {
      at: vi.fn(async () => null),
      list: vi.fn(async () => [newest]),
    } as unknown as Partial<RateService>);
    const usd = await service.reportCreditPayment(
      { ...base, publicId: payUuid1, amountOriginal: '20.00' },
      caller1,
    );
    expect(usd.amountUsdEquivalent.toFixed(2)).toBe('20.00');
    expect(usd.rateId).toBe(9n);

    await expect(
      service.reportCreditPayment(
        {
          ...base,
          publicId: payUuid2,
          paymentMethodCode: 'PAGO_MOVIL',
          referenceNumber: 'PM-1',
          amountOriginal: '100.00',
        },
        caller1,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'SERVICE_UNAVAILABLE' } });
  });

  it('stores only receipt URLs of the storage hosts, the same ones extractReceipt reads', async () => {
    const { service, repo } = makeService();
    for (const url of [
      'https://evil.example.com/r.jpg',
      'http://minio:9000/karsys-files/r.jpg',
      'http://169.254.169.254/latest/meta-data',
    ]) {
      await expect(
        service.reportCreditPayment(
          {
            ...base,
            publicId: payUuid1,
            amountOriginal: '30.00',
            receiptImageUrl: url,
          },
          caller1,
        ),
      ).rejects.toMatchObject({
        extensions: {
          code: 'VAL-001',
          details: { field: 'receiptImageUrl', reason: 'INVALID' },
        },
      });
    }
    expect(repo.payments.size).toBe(0);

    const onCdn = await service.reportCreditPayment(
      {
        ...base,
        publicId: payUuid1,
        amountOriginal: '30.00',
        receiptImageUrl: 'https://cdn.example.test/receipts/1.jpg',
      },
      caller1,
    );
    expect(onCdn.receiptImageUrl).toBe(
      'https://cdn.example.test/receipts/1.jpg',
    );
    const onStorage = await service.reportCreditPayment(
      {
        ...base,
        publicId: payUuid2,
        amountOriginal: '1.00',
        receiptImageUrl: 'https://files.example.test/karsys-files/2.jpg',
      },
      caller1,
    );
    expect(onStorage.receiptImageUrl).toBe(
      'https://files.example.test/karsys-files/2.jpg',
    );
  });
});
