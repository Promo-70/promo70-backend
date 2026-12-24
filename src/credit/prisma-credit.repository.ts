import { Injectable } from '@nestjs/common';
import type { Partner } from '../generated/prisma/client.js';
import { db } from '../common/errors.js';
import type { Tx } from '../common/transaction.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreditPartnerRow,
  CreditRepository,
  PaymentTermWithLines,
} from './credit.repository.js';

const PARTNER_SELECT = {
  id: true,
  publicId: true,
  name: true,
  partnerType: true,
  isActive: true,
  creditLimitUsd: true,
  currentBalanceUsd: true,
  paymentTermId: true,
  paymentTerm: {
    select: {
      id: true,
      publicId: true,
      name: true,
      isActive: true,
      paymentTermLines: {
        select: { daysDue: true, percent: true },
        orderBy: { daysDue: 'asc' as const },
      },
    },
  },
};

function mapPartner(
  row: {
    id: bigint;
    publicId: string;
    name: string;
    partnerType: CreditPartnerRow['partnerType'];
    isActive: boolean;
    creditLimitUsd: CreditPartnerRow['creditLimitUsd'];
    currentBalanceUsd: CreditPartnerRow['currentBalanceUsd'];
    paymentTermId: bigint | null;
    paymentTerm: {
      id: bigint;
      publicId: string;
      name: string;
      isActive: boolean;
      paymentTermLines: Array<{
        daysDue: number;
        percent: CreditPartnerRow['creditLimitUsd'];
      }>;
    } | null;
  } | null,
): CreditPartnerRow | null {
  if (!row) return null;
  return {
    id: row.id,
    publicId: row.publicId,
    name: row.name,
    partnerType: row.partnerType,
    isActive: row.isActive,
    creditLimitUsd: row.creditLimitUsd,
    currentBalanceUsd: row.currentBalanceUsd,
    paymentTermId: row.paymentTermId,
    paymentTerm: row.paymentTerm
      ? {
          id: row.paymentTerm.id,
          publicId: row.paymentTerm.publicId,
          name: row.paymentTerm.name,
          isActive: row.paymentTerm.isActive,
          lines: row.paymentTerm.paymentTermLines,
        }
      : null,
  };
}

@Injectable()
export class PrismaCreditRepository implements CreditRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findPartnerByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<CreditPartnerRow | null> {
    const client = tx ?? this.prisma;
    const row = await client.partner.findUnique({
      where: { publicId },
      select: PARTNER_SELECT,
    });
    return mapPartner(row);
  }

  async findPartnerById(id: bigint, tx?: Tx): Promise<CreditPartnerRow | null> {
    const client = tx ?? this.prisma;
    const row = await client.partner.findUnique({
      where: { id },
      select: PARTNER_SELECT,
    });
    return mapPartner(row);
  }

  async lockPartner(tx: Tx, partnerId: bigint): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "Partner" WHERE id = ${partnerId} FOR UPDATE`;
  }

  async findPaymentTermByPublicId(
    publicId: string,
    tx?: Tx,
  ): Promise<PaymentTermWithLines | null> {
    const client = tx ?? this.prisma;
    const row = await client.paymentTerm.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
        name: true,
        isActive: true,
        paymentTermLines: {
          select: { daysDue: true, percent: true },
          orderBy: { daysDue: 'asc' },
        },
      },
    });
    if (!row) return null;
    return {
      id: row.id,
      publicId: row.publicId,
      name: row.name,
      isActive: row.isActive,
      lines: row.paymentTermLines,
    };
  }

  updateCustomerCredit(
    tx: Tx,
    partnerId: bigint,
    data: { creditLimitUsd: string; paymentTermId: bigint | null },
  ): Promise<Partner> {
    return db(() =>
      tx.partner.update({
        where: { id: partnerId },
        data: {
          creditLimitUsd: data.creditLimitUsd,
          paymentTermId: data.paymentTermId,
          updatedAt: new Date(),
        },
      }),
    );
  }

  async applyCreditUsage(
    tx: Tx,
    partnerId: bigint,
    data: { newBalanceUsd: string; newCreditLimitUsd?: string },
  ): Promise<void> {
    await db(() =>
      tx.partner.update({
        where: { id: partnerId },
        data: {
          currentBalanceUsd: data.newBalanceUsd,
          ...(data.newCreditLimitUsd !== undefined
            ? { creditLimitUsd: data.newCreditLimitUsd }
            : {}),
          updatedAt: new Date(),
        },
      }),
    );
  }
}
