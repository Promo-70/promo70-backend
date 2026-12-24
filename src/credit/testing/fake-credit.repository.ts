import { Prisma, type Partner } from '../../generated/prisma/client.js';
import type {
  CreditPartnerRow,
  CreditRepository,
  PaymentTermWithLines,
} from '../credit.repository.js';

/** In-memory CreditRepository for unit tests (AF-01 RT-01 / RT-08). */
export class FakeCreditRepository implements CreditRepository {
  readonly partners = new Map<bigint, CreditPartnerRow>();
  readonly terms = new Map<string, PaymentTermWithLines>();
  readonly lockedPartnerIds: bigint[] = [];

  seedPartner(partner: CreditPartnerRow) {
    this.partners.set(partner.id, partner);
  }

  seedTerm(term: PaymentTermWithLines) {
    this.terms.set(term.publicId, term);
  }

  async findPartnerByPublicId(
    publicId: string,
  ): Promise<CreditPartnerRow | null> {
    for (const p of this.partners.values()) {
      if (p.publicId === publicId) return { ...p };
    }
    return null;
  }

  async findPartnerById(id: bigint): Promise<CreditPartnerRow | null> {
    const p = this.partners.get(id);
    return p ? { ...p } : null;
  }

  async lockPartner(_tx: unknown, partnerId: bigint): Promise<void> {
    this.lockedPartnerIds.push(partnerId);
  }

  async findPaymentTermByPublicId(
    publicId: string,
  ): Promise<PaymentTermWithLines | null> {
    return this.terms.get(publicId) ?? null;
  }

  async updateCustomerCredit(
    _tx: unknown,
    partnerId: bigint,
    data: { creditLimitUsd: string; paymentTermId: bigint | null },
  ): Promise<Partner> {
    const existing = this.partners.get(partnerId);
    if (!existing) throw new Error(`Partner ${partnerId} not found`);
    const nextTerm =
      data.paymentTermId == null
        ? null
        : [...this.terms.values()].find((t) => t.id === data.paymentTermId) ??
          null;
    const updated: CreditPartnerRow = {
      ...existing,
      creditLimitUsd: new Prisma.Decimal(data.creditLimitUsd),
      paymentTermId: data.paymentTermId,
      paymentTerm: nextTerm,
    };
    this.partners.set(partnerId, updated);
    const now = new Date();
    return {
      id: updated.id,
      publicId: updated.publicId,
      taxId: null,
      name: updated.name,
      partnerType: updated.partnerType,
      customerCategory: null,
      priceListId: null,
      paymentTermId: updated.paymentTermId,
      creditLimitUsd: updated.creditLimitUsd,
      currentBalanceUsd: updated.currentBalanceUsd,
      phone: null,
      email: null,
      address: null,
      acceptsMarketingContact: false,
      marketingConsentUpdatedAt: null,
      supplierLeadTimeDays: null,
      supplierConditions: null,
      isActive: updated.isActive,
      createdAt: now,
      updatedAt: now,
    };
  }

  async applyCreditUsage(
    _tx: unknown,
    partnerId: bigint,
    data: { newBalanceUsd: string; newCreditLimitUsd?: string },
  ): Promise<void> {
    const existing = this.partners.get(partnerId);
    if (!existing) throw new Error(`Partner ${partnerId} not found`);
    this.partners.set(partnerId, {
      ...existing,
      currentBalanceUsd: new Prisma.Decimal(data.newBalanceUsd),
      ...(data.newCreditLimitUsd !== undefined
        ? { creditLimitUsd: new Prisma.Decimal(data.newCreditLimitUsd) }
        : {}),
    });
  }
}
