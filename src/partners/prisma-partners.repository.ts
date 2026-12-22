import { Injectable } from '@nestjs/common';
import { lockRow } from '../common/audit.js';
import type { Tx } from '../common/transaction.js';
import type { Partner, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  PartnerFilter,
  PartnersRepository,
  PartnerUsage,
} from './partners.repository.js';
import type { PartnerData } from './partners.rules.js';

@Injectable()
export class PrismaPartnersRepository implements PartnersRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(filter: PartnerFilter, skip: number, take: number): Promise<Partner[]> {
    return this.prisma.partner.findMany({
      where: where(filter),
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip,
      take,
    });
  }

  count(filter: PartnerFilter): Promise<number> {
    return this.prisma.partner.count({ where: where(filter) });
  }

  findById(id: bigint, tx?: Tx): Promise<Partner | null> {
    return (tx ?? this.prisma).partner.findUnique({ where: { id } });
  }

  create(tx: Tx, data: PartnerData): Promise<Partner> {
    return tx.partner.create({
      data: data as Prisma.PartnerUncheckedCreateInput,
    });
  }

  update(tx: Tx, id: bigint, data: PartnerData): Promise<Partner> {
    return tx.partner.update({
      where: { id },
      data: { ...data, updatedAt: new Date() },
    });
  }

  async delete(tx: Tx, id: bigint): Promise<void> {
    await tx.partner.delete({ where: { id } });
  }

  lock(tx: Tx, id: bigint): Promise<void> {
    return lockRow(tx, 'Partner', id);
  }

  async usage(tx: Tx, id: bigint): Promise<PartnerUsage> {
    const [row] = await tx.$queryRaw<
      Array<{
        users: number;
        sales: number;
        purchases: number;
        rules: number;
        other: number;
        balance: string;
      }>
    >`SELECT
        (SELECT count(*)::int FROM "User" WHERE partner_id = ${id}) AS users,
        (SELECT count(*)::int FROM "Sale" WHERE customer_id = ${id}) AS sales,
        (SELECT count(*)::int FROM "Purchase" WHERE supplier_id = ${id}) AS purchases,
        (SELECT count(*)::int FROM "RepositionRule" WHERE preferred_supplier_id = ${id}) AS rules,
        (SELECT count(*)::int FROM "ClientCar" WHERE partner_id = ${id})
          + (SELECT count(*)::int FROM "Invoice" WHERE partner_id = ${id})
          + (SELECT count(*)::int FROM "Payment" WHERE partner_id = ${id})
          + (SELECT count(*)::int FROM "WarrantyClaim" WHERE customer_id = ${id}) AS other,
        (SELECT current_balance_usd::text FROM "Partner" WHERE id = ${id}) AS balance`;
    return {
      users: row.users,
      sales: row.sales,
      purchases: row.purchases,
      repositionRules: row.rules,
      other: row.other,
      balanceUsd: row.balance ?? '0',
    };
  }

  async priceListExists(id: bigint): Promise<boolean> {
    return (await this.prisma.priceList.count({ where: { id } })) > 0;
  }

  async paymentTermExists(id: bigint): Promise<boolean> {
    return (await this.prisma.paymentTerm.count({ where: { id } })) > 0;
  }
}

function where(filter: PartnerFilter): Prisma.PartnerWhereInput {
  const search = filter.search?.trim();
  const types =
    filter.partnerType === 'CUSTOMER'
      ? (['CUSTOMER', 'BOTH'] as const)
      : filter.partnerType === 'SUPPLIER'
        ? (['SUPPLIER', 'BOTH'] as const)
        : filter.partnerType === 'BOTH'
          ? (['BOTH'] as const)
          : null;
  return {
    ...(types ? { partnerType: { in: [...types] } } : {}),
    ...(filter.isActive != null ? { isActive: filter.isActive } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            {
              taxId: {
                contains: search.replace(/[\s.\-]/g, ''),
                mode: 'insensitive',
              },
            },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
}
