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

  const otherSaleUuid = '0195a000-0000-7000-8000-000000000802';
  const paidSaleUuid = '0195a000-0000-7000-8000-000000000803';

  function linkPartial(
    repo: FakePaymentsRepository,
    paymentId: bigint,
    saleId: bigint,
    amountAppliedUsd: string,
  ) {
    const id = BigInt(repo.partials.size + 100);
    repo.partials.set(id, { id, paymentId, saleId, amountAppliedUsd });
  }

  it('applies the payment to the order indicated when it was reported and refuses another salePublicId', async () => {
    const { service, repo } = makeService();
    repo.seedSale({
      ...repo.sales.get(saleUuid)!,
      id: 101n,
      publicId: otherSaleUuid,
      orderNumber: 'ORD-0101',
    });
    linkPartial(repo, 2n, 100n, '40.00');

    await expect(
      service.verifyPayment(
        { paymentPublicId: payUsdUuid, salePublicId: otherSaleUuid },
        verifier,
      ),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'salePublicId' } },
    });

    const verified = await service.verifyPayment(
      { paymentPublicId: payUsdUuid },
      verifier,
    );
    expect(verified.status).toBe('VERIFIED');
    expect(repo.sales.get(saleUuid)?.balanceDueUsd.toFixed(2)).toBe('60.00');
    expect(repo.sales.get(otherSaleUuid)?.balanceDueUsd.toFixed(2)).toBe(
      '100.00',
    );
  });

  it('refuses a credit payment above the open balance and records nothing', async () => {
    const { service, repo, audits } = makeService();
    repo.sales.set(saleUuid, {
      ...repo.sales.get(saleUuid)!,
      balanceDueUsd: new Prisma.Decimal('30.00'),
    });
    await expect(
      service.verifyPayment(
        { paymentPublicId: payUsdUuid, salePublicId: saleUuid },
        verifier,
      ),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'paymentPublicId' } },
    });
    expect(repo.payments.get(payUsdUuid)?.status).toBe('REPORTED');
    expect(repo.sales.get(saleUuid)?.balanceDueUsd.toFixed(2)).toBe('30.00');
    expect(repo.partnerBalances.get(10n)?.toFixed(2)).toBe('100.00');
    expect(audits).toHaveLength(0);
  });

  it('on a paid (non-credit) order subtracts the other verified payments and checks its status', async () => {
    const { service, repo } = makeService();
    repo.seedSale({
      id: 103n,
      publicId: paidSaleUuid,
      orderNumber: 'ORD-0103',
      customerId: 10n,
      isCreditSale: false,
      status: 'CONFIRMED',
      totalUsd: new Prisma.Decimal('60.00'),
      balanceDueUsd: new Prisma.Decimal('0.00'),
      dueDate: null,
      confirmedAt: new Date('2026-12-20T12:00:00Z'),
    });
    // A verified payment of 30.00 is already applied to the order: only 30.00 is owed.
    const now = new Date('2026-12-22T12:00:00Z');
    repo.payments.set('0195a000-0000-7000-8000-000000000903', {
      ...repo.payments.get(payUsdUuid)!,
      id: 3n,
      publicId: '0195a000-0000-7000-8000-000000000903',
      status: 'VERIFIED',
      verifiedBy: verifier.userId,
      verifiedAt: now,
    });
    linkPartial(repo, 3n, 103n, '30.00');
    linkPartial(repo, 2n, 103n, '40.00');

    await expect(
      service.verifyPayment({ paymentPublicId: payUsdUuid }, verifier),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    repo.sales.set(paidSaleUuid, {
      ...repo.sales.get(paidSaleUuid)!,
      totalUsd: new Prisma.Decimal('70.00'),
    });
    const verified = await service.verifyPayment(
      { paymentPublicId: payUsdUuid },
      verifier,
    );
    expect(verified.status).toBe('VERIFIED');
    // A paid order keeps balanceDueUsd and the customer's credit balance untouched.
    expect(repo.partnerBalances.get(10n)?.toFixed(2)).toBe('100.00');

    repo.sales.set(paidSaleUuid, {
      ...repo.sales.get(paidSaleUuid)!,
      status: 'CANCELLED',
    });
    linkPartial(repo, 1n, 103n, '10.00');
    await expect(
      service.verifyPayment({ paymentPublicId: payVesUuid }, verifier),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'salePublicId' } },
    });
  });

  it('exposes the duplicate-reference warning and the AI discrepancies to the verifier', async () => {
    const { service, repo } = makeService();
    const usd = repo.payments.get(payUsdUuid)!;
    expect(await service.duplicateReference(usd)).toBe(false);
    repo.payments.set('0195a000-0000-7000-8000-000000000904', {
      ...usd,
      id: 4n,
      publicId: '0195a000-0000-7000-8000-000000000904',
    });
    expect(await service.duplicateReference(usd)).toBe(true);

    // A whole list is answered with one query, not one per payment (no N+1).
    const before = repo.duplicateReferenceQueries;
    const many = await Promise.all(
      [...repo.payments.values()].map((p) => service.duplicateReference(p)),
    );
    expect(many.filter(Boolean).length).toBeGreaterThanOrEqual(2);
    expect(repo.duplicateReferenceQueries - before).toBe(1);

    expect(service.aiDiscrepancies(usd)).toEqual([]);
    expect(
      service.aiDiscrepancies({
        ...usd,
        aiExtraction: {
          readable: true,
          amount: '45.00',
          date: '2026-12-21T15:00:00.000Z',
          reference: 'ZEL-01',
        },
      }),
    ).toEqual(['amountOriginal']);
  });
});
