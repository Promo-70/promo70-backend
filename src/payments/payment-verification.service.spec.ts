import { describe, expect, it, vi } from 'vitest';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import type { RateService } from '../pricing/rate.service.js';
import { PaymentVerificationService } from './payment-verification.service.js';
import { FakePaymentsRepository } from './testing/fake-payments.repository.js';

describe('PaymentVerificationService (AF-03)', () => {
  const reporter: AuditActor = { userId: 1n, traceId: 't-rep' };
  const verifier: AuditActor = { userId: 2n, traceId: 't-ver' };
  const saleUuid = '0195a000-0000-7000-8000-000000000801';
  const payVesUuid = '0195a000-0000-7000-8000-000000000901';
  const payUsdUuid = '0195a000-0000-7000-8000-000000000902';

  function makeService(rateValue: string | null = '52.123456') {
    const repo = new FakePaymentsRepository();
    repo.partnerBalances.set(10n, new Prisma.Decimal('100.00'));
    repo.seedSale({
      id: 100n,
      publicId: saleUuid,
      orderNumber: 'ORD-0100',
      customerId: 10n,
      isCreditSale: true,
      status: 'CONFIRMED',
      totalUsd: new Prisma.Decimal('100.00'),
      balanceDueUsd: new Prisma.Decimal('100.00'),
      dueDate: new Date('2027-01-10T00:00:00Z'),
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
      code: 'ZELLE',
      currencyId: 1n,
      requiresReference: true,
      isActive: true,
      inBaseCurrency: true,
    });

    const now = new Date('2026-12-22T12:00:00Z');
    repo.payments.set(payVesUuid, {
      id: 1n,
      publicId: payVesUuid,
      partnerId: 10n,
      paymentMethodId: 1n,
      posSessionId: null,
      currencyId: 2n,
      rateId: 5n,
      exchangeRateVes: new Prisma.Decimal('50.000000'),
      amountOriginal: new Prisma.Decimal('2606.17'),
      amountUsdEquivalent: new Prisma.Decimal('52.12'),
      referenceNumber: 'PM-01',
      description: 'Pago en Bs',
      receiptImageUrl: null,
      aiExtraction: null,
      status: 'REPORTED',
      paymentDate: new Date('2026-12-21T15:00:00Z'),
      reportedBy: reporter.userId,
      verifiedBy: null,
      rejectionReason: null,
      verifiedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    repo.payments.set(payUsdUuid, {
      id: 2n,
      publicId: payUsdUuid,
      partnerId: 10n,
      paymentMethodId: 2n,
      posSessionId: null,
      currencyId: 1n,
      rateId: 5n,
      exchangeRateVes: new Prisma.Decimal('50.000000'),
      amountOriginal: new Prisma.Decimal('40.00'),
      amountUsdEquivalent: new Prisma.Decimal('40.00'),
      referenceNumber: 'ZEL-01',
      description: 'Pago en USD',
      receiptImageUrl: null,
      aiExtraction: null,
      status: 'REPORTED',
      paymentDate: new Date('2026-12-21T15:00:00Z'),
      reportedBy: reporter.userId,
      verifiedBy: null,
      rejectionReason: null,
      verifiedAt: null,
      createdAt: now,
      updatedAt: now,
    });

    const rates = {
      at: vi.fn(async () =>
        rateValue ? { id: 9n, rateValue: new Prisma.Decimal(rateValue) } : null,
      ),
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

    const service = new PaymentVerificationService(
      repo,
      rates,
      transactions,
      audit,
    );
    service.now = () => new Date('2026-12-23T14:00:00Z');
    return { service, repo, rates, audits };
  }

  it('verifies a VES payment using RateService.at(paymentDate), creates PaymentPartial, and reduces Sale & Partner balances', async () => {
    const { service, repo, rates, audits } = makeService('52.123456');
    const verified = await service.verifyPayment(
      { paymentPublicId: payVesUuid, salePublicId: saleUuid },
      verifier,
    );
    expect(verified.status).toBe('VERIFIED');
    expect(verified.verifiedBy).toBe(verifier.userId);
    expect(verified.rateId).toBe(9n);
    expect(verified.exchangeRateVes.toFixed(6)).toBe('52.123456');
    // 2606.17 / 52.123456 = 50.00
    expect(verified.amountUsdEquivalent.toFixed(2)).toBe('50.00');
    expect(rates.at).toHaveBeenCalledTimes(1);
    expect(repo.lockedSaleIds).toContain(100n);
    expect(repo.lockedPartnerIds).toContain(10n);
    expect(repo.partials.size).toBe(1);
    expect(repo.sales.get(saleUuid)?.balanceDueUsd.toFixed(2)).toBe('50.00');
    expect(repo.partnerBalances.get(10n)?.toFixed(2)).toBe('50.00');
    expect(audits[0].entry.action).toBe('APPROVE');

    // Second verification fails with CONFLICT (alreadyProcessed)
    await expect(
      service.verifyPayment(
        { paymentPublicId: payVesUuid, salePublicId: saleUuid },
        verifier,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
  });

  it('verifies a USD payment with rate 1 without consulting RateService', async () => {
    const { service, rates, repo } = makeService(null);
    const verified = await service.verifyPayment(
      { paymentPublicId: payUsdUuid, salePublicId: saleUuid },
      verifier,
    );
    expect(verified.status).toBe('VERIFIED');
    expect(verified.amountUsdEquivalent.toFixed(2)).toBe('40.00');
    expect(rates.at).not.toHaveBeenCalled();
    expect(repo.sales.get(saleUuid)?.balanceDueUsd.toFixed(2)).toBe('60.00');
  });

  it('rejects VES verification when no rate exists for paymentDate', async () => {
    const { service } = makeService(null);
    await expect(
      service.verifyPayment(
        { paymentPublicId: payVesUuid, salePublicId: saleUuid },
        verifier,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
  });

  it('enforces separation of duties: reporter cannot verify own payment', async () => {
    const { service } = makeService();
    await expect(
      service.verifyPayment(
        { paymentPublicId: payUsdUuid, salePublicId: saleUuid },
        reporter,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
  });

  it('rejects a REPORTED payment with mandatory reason, keeps balances untouched, and blocks subsequent verification', async () => {
    const { service, repo, audits } = makeService();
    await expect(
      service.rejectPayment(
        { paymentPublicId: payUsdUuid, reason: '   ' },
        verifier,
      ),
    ).rejects.toMatchObject({
      extensions: {
        code: 'VAL-001',
        details: { field: 'reason', reason: 'REQUIRED' },
      },
    });

    const rejected = await service.rejectPayment(
      { paymentPublicId: payUsdUuid, reason: 'Comprobante ilegible' },
      verifier,
    );
    expect(rejected.status).toBe('REJECTED');
    expect(rejected.rejectionReason).toBe('Comprobante ilegible');
    expect(repo.sales.get(saleUuid)?.balanceDueUsd.toFixed(2)).toBe('100.00');
    expect(repo.partnerBalances.get(10n)?.toFixed(2)).toBe('100.00');
    expect(audits[0].entry).toMatchObject({
      action: 'REJECT',
      reason: 'Comprobante ilegible',
    });

    await expect(
      service.verifyPayment(
        { paymentPublicId: payUsdUuid, salePublicId: saleUuid },
        verifier,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
  });
});
