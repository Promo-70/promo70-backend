import type { Tx } from '../common/transaction.js';
import type { Partner } from '../generated/prisma/client.js';
import type { PartnerType } from '../graphql/generated/enums.js';
import type { PartnerData } from './partners.rules.js';

export const PARTNERS_REPOSITORY = Symbol('PARTNERS_REPOSITORY');

export interface PartnerFilter {
  /** CUSTOMER lists customers and BOTH; SUPPLIER lists suppliers and BOTH; BOTH lists only BOTH. */
  partnerType?: PartnerType | null;
  /** Part of the name, tax id or email, any case. */
  search?: string | null;
  isActive?: boolean | null;
}

/** Records that depend on a partner: they block deleting it or removing one of its sides. */
export interface PartnerUsage {
  users: number;
  sales: number;
  purchases: number;
  repositionRules: number;
  other: number;
  balanceUsd: string;
}

export interface PartnersRepository {
  list(filter: PartnerFilter, skip: number, take: number): Promise<Partner[]>;
  count(filter: PartnerFilter): Promise<number>;
  findById(id: bigint, tx?: Tx): Promise<Partner | null>;
  create(tx: Tx, data: PartnerData): Promise<Partner>;
  update(tx: Tx, id: bigint, data: PartnerData): Promise<Partner>;
  delete(tx: Tx, id: bigint): Promise<void>;
  lock(tx: Tx, id: bigint): Promise<void>;
  usage(tx: Tx, id: bigint): Promise<PartnerUsage>;
  priceListExists(id: bigint): Promise<boolean>;
  paymentTermExists(id: bigint): Promise<boolean>;
}
