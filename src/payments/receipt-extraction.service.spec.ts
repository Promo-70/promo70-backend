import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { Prisma } from '../generated/prisma/client.js';
import { computeExtractionDiscrepancies } from './payments.rules.js';
import { ReceiptExtractionService } from './receipt-extraction.service.js';
import { FakePaymentsRepository } from './testing/fake-payments.repository.js';
import { FakeReceiptExtractionGateway } from './testing/fake-receipt-extraction.gateway.js';

describe('ReceiptExtractionService (AF-04)', () => {
  const payUuid = '0195a000-0000-7000-8000-000000000950';
  const imageUrl = 'https://cdn.example.test/receipts/001.jpg';

  function makeService(timeoutMs = 200) {
    const repo = new FakePaymentsRepository();
    const now = new Date('2026-12-23T12:00:00Z');
    repo.payments.set(payUuid, {
      id: 1n,
      publicId: payUuid,
      partnerId: 10n,
      paymentMethodId: 1n,
      posSessionId: null,
      currencyId: 1n,
      rateId: 1n,
      exchangeRateVes: new Prisma.Decimal('1.000000'),
      amountOriginal: new Prisma.Decimal('25.50'),
      amountUsdEquivalent: new Prisma.Decimal('25.50'),
      referenceNumber: 'ZEL-889900',
      description: 'Abono',
      receiptImageUrl: imageUrl,
      aiExtraction: null,
      status: 'REPORTED',
      paymentDate: now,
      reportedBy: 1n,
      verifiedBy: null,
      rejectionReason: null,
      verifiedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    const gateway = new FakeReceiptExtractionGateway();
    const config = {
      get: vi.fn((key: string) =>
        key === 'RECEIPT_EXTRACTION_TIMEOUT_MS' ? timeoutMs : undefined,
      ),
    } as unknown as ConfigService;

    const service = new ReceiptExtractionService(gateway, repo, config);
    return { service, repo, gateway };
  }

  it('returns editable suggestion on readable image, saves aiExtraction, and leaves status untouched', async () => {
    const { service, repo } = makeService();
    const res = await service.extractReceipt(
      { paymentPublicId: payUuid },
      { partnerId: 10n, canExtractAny: false },
    );
    expect(res).toMatchObject({
      readable: true,
      amount: '25.50',
      reference: 'ZEL-889900',
      confidence: { amount: 0.96, date: 0.91, reference: 0.94 },
    });
    const stored = repo.payments.get(payUuid)!;
    expect(stored.status).toBe('REPORTED');
    expect(stored.aiExtraction).toMatchObject({ readable: true, amount: '25.50' });
  });

  it('degrades to readable=false on unreadable image, gateway error, timeout, or malformed output', async () => {
    const { service, gateway } = makeService(40);

    // Unreadable
    gateway.nextResponse = { readable: false };
    const unreadable = await service.extractReceipt(
      { receiptImageUrl: imageUrl },
      { partnerId: 10n, canExtractAny: false },
    );
    expect(unreadable.readable).toBe(false);
    expect(unreadable.amount).toBeNull();

    // Gateway error
    gateway.nextError = new Error('AI 503');
    const errored = await service.extractReceipt(
      { receiptImageUrl: imageUrl },
      { partnerId: 10n, canExtractAny: false },
    );
    expect(errored.readable).toBe(false);

    // Timeout
    gateway.nextError = null;
    gateway.delayMs = 120;
    const timedOut = await service.extractReceipt(
      { receiptImageUrl: imageUrl },
      { partnerId: 10n, canExtractAny: false },
    );
    expect(timedOut.readable).toBe(false);

    // Malformed response (negative amount)
    gateway.delayMs = 0;
    gateway.nextResponse = { readable: true, amount: '-10.00' };
    const malformed = await service.extractReceipt(
      { receiptImageUrl: imageUrl },
      { partnerId: 10n, canExtractAny: false },
    );
    expect(malformed.readable).toBe(false);
  });

  it('enforces privacy (FORBIDDEN on foreign payment) and rejects invalid receipt URL', async () => {
    const { service } = makeService();
    await expect(
      service.extractReceipt(
        { paymentPublicId: payUuid },
        { partnerId: 99n, canExtractAny: false },
      ),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    await expect(
      service.extractReceipt(
        { receiptImageUrl: 'not-a-url' },
        { partnerId: 10n, canExtractAny: false },
      ),
    ).rejects.toMatchObject({
      extensions: {
        code: 'VAL-001',
        details: { field: 'receiptImageUrl', reason: 'INVALID' },
      },
    });
  });

  it('computes discrepancies between aiExtraction and final human-confirmed fields (RF-05)', () => {
    const diffs = computeExtractionDiscrepancies(
      {
        readable: true,
        amount: '25.50',
        date: '2026-12-23T14:00:00.000Z',
        reference: 'ZEL-889900',
      },
      {
        amountOriginal: '30.00',
        paymentDate: new Date('2026-12-23T15:00:00.000Z'),
        referenceNumber: 'ZEL-999999',
      },
    );
    expect(diffs).toEqual(['amountOriginal', 'referenceNumber']);
  });
});
