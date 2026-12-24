import { describe, expect, it, vi } from 'vitest';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import type { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import type { CashClosingNotifier } from './cash-closing-notifier.js';
import { CashClosingService } from './cash-closing.service.js';
import { FakeCashClosingRepository } from './testing/fake-cash-closing.repository.js';

describe('CashClosingService (AF-05)', () => {
  const cashier: AuditActor = { userId: 10n, traceId: 't-cash' };
  const manager: AuditActor = { userId: 20n, traceId: 't-mgr' };
  const sessionUuid = '0195a000-0000-7000-8000-000000000a01';

  function makeService(opts?: { missingTolerance?: boolean }) {
    const repo = new FakeCashClosingRepository();
    repo.seedMethod({
      paymentMethodId: 1n,
      paymentMethodCode: 'CASH_USD',
      paymentMethodName: 'Efectivo USD',
      currencyId: 1n,
      currencyCode: 'USD',
    });
    repo.seedMethod({
      paymentMethodId: 2n,
      paymentMethodCode: 'PAGO_MOVIL',
      paymentMethodName: 'Pago Móvil',
      currencyId: 2n,
      currencyCode: 'VES',
    });
    repo.seedSession({
      id: 1n,
      publicId: sessionUuid,
      posCode: 'CAJA-01',
      cashierId: cashier.userId,
      status: 'OPEN',
      openedAt: new Date('2026-12-23T08:00:00Z'),
      closedAt: null,
      differenceAuthorizedBy: null,
      differenceAuthorizationReason: null,
      lines: [],
    });
    repo.verifiedPayments.set(1n, [
      {
        paymentMethodId: 1n,
        paymentMethodCode: 'CASH_USD',
        paymentMethodName: 'Efectivo USD',
        currencyId: 1n,
        currencyCode: 'USD',
        amountOriginal: '100.00',
      },
      {
        paymentMethodId: 2n,
        paymentMethodCode: 'PAGO_MOVIL',
        paymentMethodName: 'Pago Móvil',
        currencyId: 2n,
        currencyCode: 'VES',
        amountOriginal: '5000.00',
      },
    ]);
    repo.reportedCounts.set(1n, 1);

    const params = {
      get: vi.fn(async (key: string) => {
        if (opts?.missingTolerance) throw new Error('Parameter missing');
        if (key === 'CASH_DIFF_TOLERANCE_USD') return new Prisma.Decimal('1.00');
        if (key === 'CASH_DIFF_TOLERANCE_VES') return new Prisma.Decimal('50.00');
        throw new Error(`Unexpected key ${key}`);
      }),
    } as unknown as SystemParameterService;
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
    const notifier: CashClosingNotifier = {
      differencePendingAuthorization: vi.fn(async () => undefined),
    };

    const service = new CashClosingService(
      repo,
      params,
      transactions,
      audit,
      notifier,
    );
    service.now = () => new Date('2026-12-23T18:00:00Z');
    return { service, repo, audits, notifier };
  }

  it('starts closing (OPEN -> CLOSING_CONTROL) with USD and VES separated and pending count', async () => {
    const { service } = makeService();
    const preview = await service.startCashClosing(sessionUuid, {
      actor: cashier,
      canAuthorize: false,
    });
    expect(preview.status).toBe('CLOSING_CONTROL');
    expect(preview.pendingPaymentsCount).toBe(1);
    expect(preview.lines).toEqual([
      {
        paymentMethodCode: 'CASH_USD',
        paymentMethodName: 'Efectivo USD',
        currencyCode: 'USD',
        expectedAmount: '100.00',
      },
      {
        paymentMethodCode: 'PAGO_MOVIL',
        paymentMethodName: 'Pago Móvil',
        currencyCode: 'VES',
        expectedAmount: '5000.00',
      },
    ]);
  });

  it('closes as CLOSED_MATCHED when USD and VES differences are within their respective tolerances', async () => {
    const { service, audits } = makeService();
    await service.startCashClosing(sessionUuid, {
      actor: cashier,
      canAuthorize: false,
    });
    const report = await service.confirmCashClosing(
      {
        posSessionPublicId: sessionUuid,
        lines: [
          { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', countedAmount: '100.50' },
          { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', countedAmount: '4960.00' },
        ],
      },
      { actor: cashier, canAuthorize: false },
    );
    expect(report.status).toBe('CLOSED_MATCHED');
    expect(report.differenceAuthorizedBy).toBeNull();
    expect(report.lines).toHaveLength(2);
    expect(audits.at(-1)?.entry.action).toBe('UPDATE');
  });

  it('requires management authorization on shortage/surplus over tolerance and rejects same-cashier authorization', async () => {
    const { service, notifier, audits } = makeService();
    await service.startCashClosing(sessionUuid, {
      actor: cashier,
      canAuthorize: false,
    });

    // Without authorization -> DIFFERENCE_AUTHORIZATION_REQUIRED + notifies management
    await expect(
      service.confirmCashClosing(
        {
          posSessionPublicId: sessionUuid,
          lines: [
            { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', countedAmount: '95.00' },
            { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', countedAmount: '5000.00' },
          ],
        },
        { actor: cashier, canAuthorize: false },
      ),
    ).rejects.toMatchObject({
      extensions: { code: 'DIFFERENCE_AUTHORIZATION_REQUIRED' },
    });
    expect(notifier.differencePendingAuthorization).toHaveBeenCalledTimes(1);

    // Same cashier cannot authorize even with permission (RF-07)
    await expect(
      service.confirmCashClosing(
        {
          posSessionPublicId: sessionUuid,
          lines: [
            { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', countedAmount: '95.00' },
            { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', countedAmount: '5000.00' },
          ],
          authorization: { reason: 'Auto-autorización inválida' },
        },
        { actor: cashier, canAuthorize: true },
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    // Manager authorizes surplus/shortage with reason -> CLOSED_WITH_DIFFERENCE + APPROVE audit
    const report = await service.confirmCashClosing(
      {
        posSessionPublicId: sessionUuid,
        lines: [
          { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', countedAmount: '95.00' },
          { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', countedAmount: '5000.00' },
        ],
        authorization: { reason: 'Faltante de $5 asumido por gerencia' },
      },
      { actor: manager, canAuthorize: true },
    );
    expect(report.status).toBe('CLOSED_WITH_DIFFERENCE');
    expect(report.differenceAuthorizedBy).toBe(manager.userId);
    expect(report.differenceAuthorizationReason).toBe(
      'Faltante de $5 asumido por gerencia',
    );
    expect(audits.at(-1)?.entry.action).toBe('APPROVE');
  });

  it('fails clearly when tolerance parameters are missing (RT-04)', async () => {
    const { service } = makeService({ missingTolerance: true });
    await service.startCashClosing(sessionUuid, {
      actor: cashier,
      canAuthorize: false,
    });
    await expect(
      service.confirmCashClosing(
        {
          posSessionPublicId: sessionUuid,
          lines: [
            { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', countedAmount: '100.00' },
          ],
        },
        { actor: cashier, canAuthorize: false },
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });
  });

  it('only lets the session cashier close it, unless the caller can authorize differences', async () => {
    const { service } = makeService();
    const other: AuditActor = { userId: 30n, traceId: 't-other' };
    await expect(
      service.startCashClosing(sessionUuid, { actor: other, canAuthorize: false }),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    await service.startCashClosing(sessionUuid, {
      actor: cashier,
      canAuthorize: false,
    });
    await expect(
      service.confirmCashClosing(
        {
          posSessionPublicId: sessionUuid,
          lines: [
            { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', countedAmount: '100.00' },
            { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', countedAmount: '5000.00' },
          ],
        },
        { actor: other, canAuthorize: false },
      ),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    const report = await service.confirmCashClosing(
      {
        posSessionPublicId: sessionUuid,
        lines: [
          { paymentMethodCode: 'CASH_USD', currencyCode: 'USD', countedAmount: '100.00' },
          { paymentMethodCode: 'PAGO_MOVIL', currencyCode: 'VES', countedAmount: '5000.00' },
        ],
      },
      { actor: manager, canAuthorize: true },
    );
    expect(report.status).toBe('CLOSED_MATCHED');
  });
});
