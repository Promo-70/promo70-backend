import type { I18nContext } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import type { AuditRecorder } from '../common/audit.js';
import type { TransactionService, Tx } from '../common/transaction.js';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ContactConsentService } from './contact-consent.service.js';

describe('ContactConsentService (SC-03)', () => {
  let i18n: I18nContext;
  const actor = { userId: 10n, traceId: 'trace-consent' };

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  function makeService(
    partner: {
      id: bigint;
      publicId: string;
      acceptsMarketingContact: boolean;
      marketingConsentUpdatedAt: Date | null;
    } | null,
  ) {
    const partnerUpdate = vi.fn(
      async ({
        data,
      }: {
        data: {
          acceptsMarketingContact: boolean;
          marketingConsentUpdatedAt: Date;
        };
      }) => {
        if (partner) {
          partner.acceptsMarketingContact = data.acceptsMarketingContact;
          partner.marketingConsentUpdatedAt = data.marketingConsentUpdatedAt;
        }
        return data;
      },
    );
    const calls: string[] = [];
    const tx = {
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ partnerId: partner?.id ?? null }),
      },
      partner: {
        findUnique: vi.fn(() => {
          calls.push('read');
          return Promise.resolve(partner ? { ...partner } : null);
        }),
        update: partnerUpdate,
      },
      $queryRaw: vi.fn(() => {
        calls.push('lock');
        return Promise.resolve([]);
      }),
    } as unknown as Tx;
    const prisma = {
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValue(partner ? { partner } : { partner: null }),
      },
    } as unknown as PrismaService;
    const transactions = {
      run: vi.fn((fn: (t: Tx) => Promise<unknown>) => fn(tx)),
    } as unknown as TransactionService;
    const audit = { record: vi.fn().mockResolvedValue(undefined) };
    const service = new ContactConsentService(
      prisma,
      transactions,
      audit as unknown as AuditRecorder,
    );
    return { service, partnerUpdate, audit, calls };
  }

  it('fails with FAILED_PRECONDITION (errors.promotions.noPartner) when the user has no Partner', async () => {
    const { service } = makeService(null);
    expect(await service.myMarketingConsent(10n)).toEqual({
      acceptsMarketingContact: false,
      updatedAt: null,
    });

    const err = await i18n.run('es', () =>
      service.setMarketingConsent(true, actor).catch((e: unknown) => e),
    );
    expect(err).toBeInstanceOf(GraphQLError);
    expect((err as GraphQLError).extensions.code).toBe('FAILED_PRECONDITION');
    expect((err as GraphQLError).message).toContain('ficha de cliente');
  });

  it('records timestamp and audits on change, and is idempotent when value does not change', async () => {
    const partner = {
      id: 5n,
      publicId: '01950000-0000-7000-8000-000000000005',
      acceptsMarketingContact: false,
      marketingConsentUpdatedAt: null as Date | null,
    };
    const { service, partnerUpdate, audit, calls } = makeService(partner);
    const fixedNow = new Date('2026-12-22T15:00:00Z');
    service.now = () => fixedNow;

    // Idempotent call with same value (false) -> no write, no audit
    const same = await service.setMarketingConsent(false, actor);
    expect(same).toEqual({ acceptsMarketingContact: false, updatedAt: null });
    expect(partnerUpdate).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();

    // Changing to true -> writes timestamp and audits Partner UPDATE
    const accepted = await service.setMarketingConsent(true, actor);
    expect(accepted).toEqual({
      acceptsMarketingContact: true,
      updatedAt: fixedNow,
    });
    expect(partnerUpdate).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
    // The Partner row is locked before its old value is read, on every call.
    expect(calls).toEqual(['lock', 'read', 'lock', 'read']);
  });
});
