import { describe, expect, it, vi } from 'vitest';
import type { AuditActor, AuditEntry, AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  CreditOverrideRejectedError,
  CreditService,
} from './credit.service.js';
import { CreditOverrideDecision } from './credit.types.js';
import { FakeCreditRepository } from './testing/fake-credit.repository.js';

describe('CreditService (AF-01)', () => {
  const actor: AuditActor = { userId: 7n, traceId: 'trace-credit-1' };
  const customerUuid = '0195a000-0000-7000-8000-000000000101';
  const supplierUuid = '0195a000-0000-7000-8000-000000000102';
  const termUuid = '0195a000-0000-7000-8000-000000000201';

  function makeService() {
    const repo = new FakeCreditRepository();
    const term = {
      id: 10n,
      publicId: termUuid,
      name: 'Crédito 15 días',
      isActive: true,
      lines: [{ daysDue: 15, percent: new Prisma.Decimal('100.00') }],
    };
    repo.seedTerm(term);
    repo.seedPartner({
      id: 1n,
      publicId: customerUuid,
      name: 'Cliente Demo',
      partnerType: 'CUSTOMER',
      isActive: true,
      creditLimitUsd: new Prisma.Decimal('100.00'),
      currentBalanceUsd: new Prisma.Decimal('40.00'),
      paymentTermId: term.id,
      paymentTerm: term,
    });
    repo.seedPartner({
      id: 2n,
      publicId: supplierUuid,
      name: 'Proveedor Demo',
      partnerType: 'SUPPLIER',
      isActive: true,
      creditLimitUsd: new Prisma.Decimal('0.00'),
      currentBalanceUsd: new Prisma.Decimal('0.00'),
      paymentTermId: null,
      paymentTerm: null,
    });

    const audits: Array<{ actor: AuditActor; entry: AuditEntry }> = [];
    const audit: AuditRecorder = {
      record: vi.fn(async (a, e) => {
        audits.push({ actor: a, entry: e });
      }),
    };
    const transactions = {
      run: vi.fn(async <T>(fn: (tx: Tx) => Promise<T>): Promise<T> =>
        fn({} as Tx),
      ),
    } as unknown as TransactionService;

    const service = new CreditService(repo, transactions, audit);
    service.now = () => new Date('2026-12-23T14:00:00Z');
    return { service, repo, audits };
  }

  it('sets customer credit limit and term and audits old/new values with reason', async () => {
    const { service, repo, audits } = makeService();
    const updated = await service.setCustomerCredit(
      {
        partnerPublicId: customerUuid,
        creditLimitUsd: '250.00',
        paymentTermPublicId: termUuid,
        reason: 'Revisión anual de crédito',
      },
      actor,
    );
    expect(updated.creditLimitUsd.toFixed(2)).toBe('250.00');
    expect(repo.lockedPartnerIds).toContain(1n);
    expect(audits).toHaveLength(1);
    expect(audits[0].entry).toMatchObject({
      action: 'UPDATE',
      entityName: 'Partner',
      entityPublicId: customerUuid,
      oldValues: { creditLimitUsd: '100.00' },
      newValues: { creditLimitUsd: '250.00' },
      reason: 'Revisión anual de crédito',
    });
  });

  it('rejects non-customer partner on setCustomerCredit and creditStatus', async () => {
    const { service } = makeService();
    await expect(
      service.setCustomerCredit(
        {
          partnerPublicId: supplierUuid,
          creditLimitUsd: '100.00',
          reason: 'No aplica a proveedor',
        },
        actor,
      ),
    ).rejects.toMatchObject({ extensions: { code: 'CONFLICT' } });

    await expect(service.creditStatus(supplierUuid)).rejects.toMatchObject({
      extensions: { code: 'CONFLICT' },
    });
  });

  it('approves credit sale within limit, locks Partner, updates balance and returns dueDate', async () => {
    const { service, repo } = makeService();
    const approval = await service.assertWithinLimit(1n, '60.00', {} as Tx, {
      actor,
      asOf: new Date('2026-12-23T14:00:00Z'),
    });
    expect(repo.lockedPartnerIds).toContain(1n);
    expect(approval.balanceDueUsd).toBe('60.00');
    expect(approval.dueDate.toISOString().slice(0, 10)).toBe('2027-01-07');
    expect(approval.creditOverrideBy).toBeNull();
    expect(repo.partners.get(1n)?.currentBalanceUsd.toFixed(2)).toBe('100.00');
  });

  it('alerts with CREDIT_LIMIT_EXCEEDED details when exceeding limit without override', async () => {
    const { service } = makeService();
    await expect(
      service.assertWithinLimit(1n, '75.00', {} as Tx, { actor }),
    ).rejects.toMatchObject({
      extensions: {
        code: 'CREDIT_LIMIT_EXCEEDED',
        details: { limitUsd: '100.00', balanceUsd: '40.00', excessUsd: '15.00' },
      },
    });
  });

  it('extends limit on EXTEND override with permission and reason, and audits APPROVE', async () => {
    const { service, repo, audits } = makeService();
    const approval = await service.assertWithinLimit(1n, '75.00', {} as Tx, {
      actor,
      salePublicId: '0195a000-0000-7000-8000-000000000999',
      canOverride: true,
      override: {
        decision: CreditOverrideDecision.EXTEND,
        newLimitUsd: '150.00',
        reason: 'Cliente recurrente aprobado por gerencia',
      },
    });
    expect(approval.creditOverrideBy).toBe(7n);
    expect(approval.creditOverrideReason).toBe(
      'Cliente recurrente aprobado por gerencia',
    );
    expect(repo.partners.get(1n)?.creditLimitUsd.toFixed(2)).toBe('150.00');
    expect(repo.partners.get(1n)?.currentBalanceUsd.toFixed(2)).toBe('115.00');
    expect(audits).toHaveLength(1);
    expect(audits[0].entry.action).toBe('APPROVE');
  });

  it('rejects override without reason or without credit.limit.override permission', async () => {
    const { service } = makeService();
    await expect(
      service.assertWithinLimit(1n, '75.00', {} as Tx, {
        actor,
        canOverride: false,
        override: {
          decision: CreditOverrideDecision.EXTEND,
          reason: 'Sin permiso',
        },
      }),
    ).rejects.toMatchObject({ extensions: { code: 'FORBIDDEN' } });

    await expect(
      service.assertWithinLimit(1n, '75.00', {} as Tx, {
        actor,
        canOverride: true,
        override: {
          decision: CreditOverrideDecision.EXTEND,
          reason: '   ',
        },
      }),
    ).rejects.toMatchObject({
      extensions: { code: 'VAL-001', details: { field: 'reason', reason: 'REQUIRED' } },
    });
  });

  it('throws CreditOverrideRejectedError on REJECT and records REJECT audit', async () => {
    const { service, repo, audits } = makeService();
    let caught: unknown;
    try {
      await service.assertWithinLimit(1n, '75.00', {} as Tx, {
        actor,
        salePublicId: '0195a000-0000-7000-8000-000000000888',
        canOverride: true,
        override: {
          decision: CreditOverrideDecision.REJECT,
          reason: 'Mora pendiente',
        },
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(CreditOverrideRejectedError);
    expect(repo.partners.get(1n)?.currentBalanceUsd.toFixed(2)).toBe('40.00');

    await service.recordCreditRejection(
      actor,
      caught as CreditOverrideRejectedError,
    );
    expect(audits).toHaveLength(1);
    expect(audits[0].entry).toMatchObject({
      action: 'REJECT',
      entityName: 'Sale',
      reason: 'Mora pendiente',
    });
  });

  it('rejects customer without an active payment term', async () => {
    const { service, repo } = makeService();
    repo.partners.get(1n)!.paymentTerm = null;
    repo.partners.get(1n)!.paymentTermId = null;
    await expect(
      service.assertWithinLimit(1n, '10.00', {} as Tx, { actor }),
    ).rejects.toMatchObject({ extensions: { code: 'FAILED_PRECONDITION' } });
  });

  it('refuses a credit sale for an inactive customer without touching its balance', async () => {
    const { service, repo } = makeService();
    repo.partners.get(1n)!.isActive = false;
    await expect(
      service.assertWithinLimit(1n, '10.00', {} as Tx, { actor }),
    ).rejects.toMatchObject({
      extensions: { code: 'CONFLICT', details: { field: 'customerId' } },
    });
    expect(repo.partners.get(1n)!.currentBalanceUsd.toFixed(2)).toBe('40.00');
  });
});
