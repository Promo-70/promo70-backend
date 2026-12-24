import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import { computeExtractionDiscrepancies } from './payments.rules.js';
import { ReceiptExtractionService } from './receipt-extraction.service.js';
import { FakePaymentsRepository } from './testing/fake-payments.repository.js';
import { FakeReceiptExtractionGateway } from './testing/fake-receipt-extraction.gateway.js';

describe('ReceiptExtractionService (AF-04)', () => {
  const payUuid = '0195a000-0000-7000-8000-000000000950';
  const imageUrl = 'https://cdn.example.test/receipts/001.jpg';
  const actor: AuditActor = { userId: 1n, traceId: 't-ext' };

  function makeService(timeoutMs = 200, env: Record<string, unknown> = {}) {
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
    const settings: Record<string, unknown> = {
      RECEIPT_EXTRACTION_TIMEOUT_MS: timeoutMs,
      RECEIPT_IMAGE_HOSTS: 'cdn.example.test',
      STORAGE_ENDPOINT: 'http://localhost:9000',
      ...env,
    };
    const config = {
      get: vi.fn((key: string) => settings[key]),
    } as unknown as ConfigService;
    const transactions = {
      run: vi.fn(async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> =>
        fn({} as Tx),
      ),
    } as unknown as TransactionService;
    const audits: AuditEntry[] = [];
    const audit: AuditRecorder = {
      record: vi.fn(async (_a, e) => {
        audits.push(e);
      }),
    };

    const service = new ReceiptExtractionService(
      gateway,
      repo,
      config,
      transactions,
      audit,
    );
    return { service, repo, gateway, audits };
  }

  it('returns editable suggestion on readable image, saves aiExtraction (audited), and leaves status untouched', async () => {
    const { service, repo, audits } = makeService();
    const res = await service.extractReceipt(
      { paymentPublicId: payUuid },
      { actor, partnerId: 10n, canExtractAny: false },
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
    expect(audits).toEqual([
      expect.objectContaining({
        action: 'UPDATE',
        entityName: 'Payment',
        entityPublicId: payUuid,
      }),
    ]);
  });

  it('degrades to readable=false on unreadable image, gateway error, timeout, or malformed output', async () => {
    const { service, gateway } = makeService(40);

    // Unreadable
    gateway.nextResponse = { readable: false };
    const unreadable = await service.extractReceipt(
      { receiptImageUrl: imageUrl },
      { actor, partnerId: 10n, canExtractAny: false },
    );
    expect(unreadable.readable).toBe(false);
    expect(unreadable.amount).toBeNull();

    // Gateway error
    gateway.nextError = new Error('AI 503');
    const errored = await service.extractReceipt(
      { receiptImageUrl: imageUrl },
      { actor, partnerId: 10n, canExtractAny: false },
    );
    expect(errored.readable).toBe(false);

    // Timeout
    gateway.nextError = null;
    gateway.delayMs = 120;
    const timedOut = await service.extractReceipt(
      { receiptImageUrl: imageUrl },
      { actor, partnerId: 10n, canExtractAny: false },
    );
    expect(timedOut.readable).toBe(false);

    // Malformed response (negative amount)
    gateway.delayMs = 0;
    gateway.nextResponse = { readable: true, amount: '-10.00' };
    const malformed = await service.extractReceipt(
      { receiptImageUrl: imageUrl },
      { actor, partnerId: 10n, canExtractAny: false },
    );
    expect(malformed.readable).toBe(false);
  });

  it('enforces privacy (NOT_FOUND on foreign payment) and rejects invalid receipt URL', async () => {
    const { service } = makeService();
    await expect(
      service.extractReceipt(
        { paymentPublicId: payUuid },
        { actor, partnerId: 99n, canExtractAny: false },
      ),
    ).rejects.toMatchObject({ extensions: { code: 'NOT_FOUND' } });
    // Staff with payments.receipt.extract reach any payment
    const staff = await service.extractReceipt(
      { paymentPublicId: payUuid },
      { actor, partnerId: 99n, canExtractAny: true },
    );
    expect(staff.readable).toBe(true);

    await expect(
      service.extractReceipt(
        { receiptImageUrl: 'not-a-url' },
        { actor, partnerId: 10n, canExtractAny: false },
      ),
    ).rejects.toMatchObject({
      extensions: {
        code: 'VAL-001',
        details: { field: 'receiptImageUrl', reason: 'INVALID' },
      },
    });
  });

  it('only reads images of the configured storage hosts (no SSRF)', async () => {
    const { service, gateway } = makeService();
    for (const url of [
      'http://169.254.169.254/latest/meta-data',
      'https://evil.example.com/r.jpg',
      'https://user:pw@cdn.example.test/r.jpg',
    ]) {
      await expect(
        service.extractReceipt(
          { receiptImageUrl: url },
          { actor, partnerId: 10n, canExtractAny: true },
        ),
      ).rejects.toMatchObject({
        extensions: {
          code: 'VAL-001',
          details: { field: 'receiptImageUrl', reason: 'INVALID' },
        },
      });
    }
    gateway.nextResponse = { readable: false };
    const storage = await service.extractReceipt(
      { receiptImageUrl: 'http://localhost:9000/karsys-files/r.jpg' },
      { actor, partnerId: 10n, canExtractAny: false },
    );
    expect(storage.readable).toBe(false);
  });

  it('does not allow the internal STORAGE_ENDPOINT when a public storage endpoint is set', async () => {
    const { service, gateway } = makeService(200, {
      STORAGE_ENDPOINT: 'http://minio:9000',
      STORAGE_PUBLIC_ENDPOINT: 'http://localhost:9000',
    });
    await expect(
      service.extractReceipt(
        { receiptImageUrl: 'http://minio:9000/karsys-files/r.jpg' },
        { actor, partnerId: 10n, canExtractAny: true },
      ),
    ).rejects.toMatchObject({
      extensions: { details: { field: 'receiptImageUrl', reason: 'INVALID' } },
    });
    gateway.nextResponse = { readable: false };
    const res = await service.extractReceipt(
      { receiptImageUrl: 'http://localhost:9000/karsys-files/r.jpg' },
      { actor, partnerId: 10n, canExtractAny: false },
    );
    expect(res.readable).toBe(false);
  });

  it('audits the aiExtraction actually replaced, read again under lock inside the transaction', async () => {
    const { service, repo, audits } = makeService();
    const concurrent = { readable: false, extractedAt: '2026-12-23T11:59:00.000Z' };
    const lock = repo.lockPayment.bind(repo);
    vi.spyOn(repo, 'lockPayment').mockImplementation(async (tx, id) => {
      // Another extraction saved its result after this one read the payment.
      repo.payments.set(payUuid, {
        ...repo.payments.get(payUuid)!,
        aiExtraction: concurrent,
      });
      return lock(tx, id);
    });
    await service.extractReceipt(
      { paymentPublicId: payUuid },
      { actor, partnerId: 10n, canExtractAny: false },
    );
    expect(repo.lockedPaymentIds).toEqual([1n]);
    expect(audits).toHaveLength(1);
    expect(audits[0].oldValues).toEqual({ aiExtraction: concurrent });
    expect(repo.payments.get(payUuid)!.aiExtraction).toMatchObject({
      readable: true,
    });
  });

  it('does not save nor audit when the payment stopped being REPORTED before the lock', async () => {
    const { service, repo, audits } = makeService();
    const lock = repo.lockPayment.bind(repo);
    vi.spyOn(repo, 'lockPayment').mockImplementation(async (tx, id) => {
      repo.payments.set(payUuid, {
        ...repo.payments.get(payUuid)!,
        status: 'VERIFIED',
      });
      return lock(tx, id);
    });
    await service.extractReceipt(
      { paymentPublicId: payUuid },
      { actor, partnerId: 10n, canExtractAny: false },
    );
    expect(repo.payments.get(payUuid)!.aiExtraction).toBeNull();
    expect(audits).toHaveLength(0);
  });

  it('with a payment reads only its stored receipt and keeps the result only while REPORTED', async () => {
    const { service, repo, audits } = makeService();
    await expect(
      service.extractReceipt(
        {
          paymentPublicId: payUuid,
          receiptImageUrl: 'https://cdn.example.test/receipts/other.jpg',
        },
        { actor, partnerId: 10n, canExtractAny: false },
      ),
    ).rejects.toMatchObject({
      extensions: { details: { field: 'receiptImageUrl', reason: 'INVALID' } },
    });

    repo.payments.set(payUuid, {
      ...repo.payments.get(payUuid)!,
      status: 'VERIFIED',
    });
    const res = await service.extractReceipt(
      { paymentPublicId: payUuid },
      { actor, partnerId: 10n, canExtractAny: false },
    );
    expect(res.readable).toBe(true);
    expect(repo.payments.get(payUuid)!.aiExtraction).toBeNull();
    expect(audits).toHaveLength(0);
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
