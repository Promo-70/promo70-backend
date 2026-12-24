import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { Prisma, type Partner } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  PARTNERS_REPOSITORY,
  type PartnerFilter,
  type PartnersRepository,
} from './partners.repository.js';
import {
  CREDIT_FIELDS,
  isCustomer,
  partnerData,
  selfPartnerData,
  typeChangeBlocker,
  type PartnerData,
  type PartnerInput,
  type SelfPartnerInput,
} from './partners.rules.js';

/** Permission check of the caller, computed by the resolver. */
export type Can = (permission: string) => boolean;

export const CREDIT_PERMISSION = 'partners.credit.update';

/**
 * Customers and suppliers (GC-04). Every user has a partner record, created by a database trigger
 * when the user is inserted; staff create the others here. Every change is audited.
 */
@Injectable()
export class PartnersService {
  constructor(
    @Inject(PARTNERS_REPOSITORY) private readonly repo: PartnersRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  list(filter: PartnerFilter, skip?: number | null, take?: number | null) {
    const p = page(skip, take);
    return this.repo.list(filter, p.skip, p.take);
  }

  count(filter: PartnerFilter) {
    return this.repo.count(filter);
  }

  findById(id: bigint) {
    return this.repo.findById(id);
  }

  /** The caller's own record; null only for a user created before GC-04 and not yet migrated. */
  async mine(partnerId: bigint | null | undefined): Promise<Partner | null> {
    return partnerId == null ? null : this.repo.findById(partnerId);
  }

  async create(
    input: PartnerInput,
    actor: AuditActor,
    can: Can,
  ): Promise<Partner> {
    const data = partnerData(input, null);
    await this.checkReferences(data, can);
    return this.write(async (tx) => {
      const partner = await this.repo.create(tx, data);
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'Partner',
          entityPublicId: partner.publicId,
          newValues: partner,
        },
        tx,
      );
      return partner;
    });
  }

  async update(
    id: bigint,
    input: PartnerInput,
    actor: AuditActor,
    can: Can,
  ): Promise<Partner> {
    const existing = await this.repo.findById(id);
    if (!existing) throw notFoundError();
    const data = partnerData(input, existing);
    await this.checkReferences(data, can);
    creditThroughCreditModule(data, existing);
    return this.change(id, data, actor);
  }

  /** The caller edits their own record: contact data, tax id and marketing consent only. */
  async updateMine(
    partnerId: bigint | null | undefined,
    input: SelfPartnerInput,
    actor: AuditActor,
  ) {
    if (partnerId == null) throw notFoundError();
    const existing = await this.repo.findById(partnerId);
    if (!existing) throw notFoundError();
    return this.change(partnerId, selfPartnerData(input, existing), actor);
  }

  /** Only a partner nothing refers to can be deleted; otherwise deactivate it (isActive false). */
  async delete(id: bigint, actor: AuditActor): Promise<Partner> {
    return this.write(async (tx) => {
      await this.repo.lock(tx, id);
      const existing = await this.repo.findById(id, tx);
      if (!existing) throw notFoundError();
      const usage = await this.repo.usage(tx, id);
      if (
        usage.users +
          usage.sales +
          usage.purchases +
          usage.repositionRules +
          usage.other >
        0
      )
        throw conflictError('id', t('errors.partners.inUse'));
      await this.repo.delete(tx, id);
      await this.audit.record(
        actor,
        {
          action: 'DELETE',
          entityName: 'Partner',
          entityPublicId: existing.publicId,
          oldValues: existing,
        },
        tx,
      );
      return existing;
    });
  }

  private change(
    id: bigint,
    data: PartnerData,
    actor: AuditActor,
  ): Promise<Partner> {
    return this.write(async (tx) => {
      await this.repo.lock(tx, id);
      const before = await this.repo.findById(id, tx);
      if (!before) throw notFoundError();
      if (data.partnerType && data.partnerType !== before.partnerType) {
        const blocker = typeChangeBlocker(
          before.partnerType,
          data.partnerType,
          await this.repo.usage(tx, id),
        );
        if (blocker)
          throw conflictError('partnerType', t(`errors.partners.${blocker}`));
      }
      const after = await this.repo.update(tx, id, data);
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'Partner',
          entityPublicId: after.publicId,
          oldValues: pick(before, Object.keys(data)),
          newValues: pick(after, Object.keys(data)),
        },
        tx,
      );
      return after;
    });
  }

  private async checkReferences(data: PartnerData, can: Can) {
    for (const field of CREDIT_FIELDS) {
      const value = data[field];
      const isDefault =
        value === undefined ||
        value === null ||
        (field === 'creditLimitUsd' && Number(value) === 0);
      if (!isDefault && !can(CREDIT_PERMISSION))
        throw new GraphQLError(t('errors.partners.creditForbidden'), {
          extensions: { code: 'FORBIDDEN', details: { field } },
        });
    }
    if (
      data.priceListId != null &&
      !(await this.repo.priceListExists(data.priceListId))
    )
      throw validationError('priceListId', 'INVALID');
    if (
      data.paymentTermId != null &&
      !(await this.repo.paymentTermExists(data.paymentTermId))
    )
      throw validationError('paymentTermId', 'INVALID');
  }

  /** Runs a write; tax_id is the only unique column a partner write can repeat, so P2002 names it. */
  private async write<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    try {
      return await this.transactions.run(fn);
    } catch (error) {
      if (isUniqueViolation(error))
        throw conflictError('taxId', t('errors.partners.taxIdTaken'));
      throw error;
    }
  }
}

/**
 * A customer's credit limit and payment term change only through setCustomerCredit (AF-01 RF-05,
 * RF-06): credit.limit.update, a mandatory reason and the change history in AuditLog. Sending the
 * values the customer already has is accepted (a form that sends every field); a supplier-only
 * partner keeps its payment term here.
 */
function creditThroughCreditModule(data: PartnerData, existing: Partner) {
  if (!isCustomer(data.partnerType ?? existing.partnerType)) return;
  const changed =
    data.creditLimitUsd !== undefined &&
    !new Prisma.Decimal(data.creditLimitUsd).equals(existing.creditLimitUsd)
      ? 'creditLimitUsd'
      : data.paymentTermId !== undefined &&
          data.paymentTermId !== existing.paymentTermId
        ? 'paymentTermId'
        : null;
  if (changed)
    throw new GraphQLError(t('errors.partners.creditViaSetCustomerCredit'), {
      extensions: {
        code: 'VAL-001',
        details: { field: changed, reason: 'INVALID' },
      },
    });
}

function pick(row: object, keys: string[]): Record<string, unknown> {
  const source = row as Record<string, unknown>;
  return Object.fromEntries(keys.map((k) => [k, source[k]]));
}

function isUniqueViolation(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError)
    return error.code === 'P2002';
  return (
    error instanceof GraphQLError && error.extensions.prismaCode === 'P2002'
  );
}
