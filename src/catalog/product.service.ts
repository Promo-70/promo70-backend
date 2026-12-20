import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
  lockRow,
} from '../common/audit.js';
import {
  conflictError,
  db,
  mustExist,
  notFoundError,
  page,
} from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { productData } from './catalog.rules.js';
import type {
  ProductCreateInput,
  ProductFilter,
  ProductUpdateInput,
} from './catalog.types.js';

/** What the user may change on a product besides catalog data (GC-01). */
export interface PriceAuthority {
  /** pricing.price.update */
  price: boolean;
  /** pricing.cost.update */
  cost: boolean;
}

/**
 * Parts. Every write runs in one transaction with its audit entry (who, when, before and after):
 * if the entry cannot be written, the change is rolled back.
 */
@Injectable()
export class ProductService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  list(filter: ProductFilter = {}, skip?: number | null, take?: number | null) {
    return db(() =>
      this.prisma.product.findMany({
        where: where(filter),
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        ...page(skip, take),
      }),
    );
  }

  count(filter: ProductFilter = {}) {
    return db(() => this.prisma.product.count({ where: where(filter) }));
  }

  get(id: bigint) {
    return db(() => this.prisma.product.findUnique({ where: { id } }));
  }

  create(input: ProductCreateInput, actor: AuditActor) {
    const data = productData(input, true);
    return this.transactions.run(async (tx) => {
      await checkReferences(tx, data);
      await checkSku(tx, null, data.internalSku!);
      const created = await tx.product.create({
        data: toPrisma(data) as Prisma.ProductUncheckedCreateInput,
      });
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'Product',
          entityPublicId: created.publicId,
          newValues: created,
        },
        tx,
      );
      return created;
    });
  }

  /**
   * Changing priceUsd or costUsd needs its own permission (GC-01): sending the value it already has
   * is not a change, so forms that send every field keep working. The initial price on create only
   * needs catalog.product.create.
   */
  update(
    id: bigint,
    input: ProductUpdateInput,
    actor: AuditActor,
    authority: PriceAuthority = { price: true, cost: true },
  ) {
    const data = productData(input, false);
    return this.transactions.run(async (tx) => {
      await lockRow(tx, 'Product', id);
      const current = await tx.product.findUnique({ where: { id } });
      if (!current) throw notFoundError();
      if (!authority.price && changes(current.priceUsd, data.priceUsd))
        throw forbidden('priceUsd', 'errors.pricing.priceForbidden');
      if (!authority.cost && changes(current.costUsd, data.costUsd))
        throw forbidden('costUsd', 'errors.pricing.costForbidden');
      await checkReferences(tx, data);
      if (data.internalSku) await checkSku(tx, id, data.internalSku);
      if (
        data.fitmentType === 'UNIVERSAL' &&
        current.fitmentType !== 'UNIVERSAL'
      ) {
        const compatibilities = await tx.productCompatibility.count({
          where: { productId: id },
        });
        if (compatibilities > 0)
          throw conflictError(
            'fitmentType',
            t('errors.catalog.universalWithCompatibilities'),
          );
      }
      const updated = await tx.product.update({
        where: { id },
        data: { ...toPrisma(data), updatedAt: new Date() },
      });
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'Product',
          entityPublicId: updated.publicId,
          oldValues: current,
          newValues: updated,
        },
        tx,
      );
      return updated;
    });
  }

  /** Fails with FOREIGN_KEY once the product has stock, sales or other history: deactivate it instead. */
  delete(id: bigint, actor: AuditActor) {
    return this.transactions.run(async (tx) => {
      await lockRow(tx, 'Product', id);
      const current = await tx.product.findUnique({ where: { id } });
      if (!current) throw notFoundError();
      await tx.product.delete({ where: { id } });
      await this.audit.record(
        actor,
        {
          action: 'DELETE',
          entityName: 'Product',
          entityPublicId: current.publicId,
          oldValues: current,
        },
        tx,
      );
      return current;
    });
  }
}

async function checkReferences(tx: Tx, data: ReturnType<typeof productData>) {
  const id = { select: { id: true } } as const;
  if (data.categoryId != null) {
    await mustExist(
      'categoryId',
      tx.productCategory.findUnique({ where: { id: data.categoryId }, ...id }),
    );
  }
  if (data.unitMeasureId != null) {
    await mustExist(
      'unitMeasureId',
      tx.unitMeasure.findUnique({ where: { id: data.unitMeasureId }, ...id }),
    );
  }
  if (data.manufacturerId != null) {
    await mustExist(
      'manufacturerId',
      tx.manufacturer.findUnique({ where: { id: data.manufacturerId }, ...id }),
    );
  }
  if (data.taxId != null) {
    await mustExist(
      'taxId',
      tx.tax.findUnique({ where: { id: data.taxId }, ...id }),
    );
  }
}

async function checkSku(tx: Tx, id: bigint | null, internalSku: string) {
  const taken = await tx.product.findFirst({
    where: {
      internalSku: { equals: internalSku, mode: 'insensitive' },
      NOT: id == null ? undefined : { id },
    },
    select: { id: true },
  });
  if (taken) throw conflictError('internalSku', t('errors.catalog.codeTaken'));
}

/** JSON null must be sent to Prisma as DbNull. */
function toPrisma(data: ReturnType<typeof productData>) {
  const { technicalSpecs, ...rest } = data;
  if (technicalSpecs === undefined) return rest;
  return {
    ...rest,
    technicalSpecs:
      technicalSpecs === null
        ? Prisma.DbNull
        : (technicalSpecs as Prisma.InputJsonObject),
  };
}

function where(filter: ProductFilter): Prisma.ProductWhereInput {
  const search = filter.search?.trim();
  const contains = { contains: search, mode: 'insensitive' } as const;
  return {
    categoryId: filter.categoryId ?? undefined,
    isActive: filter.isActive ?? undefined,
    fitmentType: filter.fitmentType ?? undefined,
    manufacturerId: filter.manufacturerId ?? undefined,
    OR: search
      ? [
          { name: contains },
          { oemCode: contains },
          { internalSku: contains },
          { manufacturer: { name: contains } },
        ]
      : undefined,
  };
}

/** Whether an update sets a money field to another value (`undefined` = not sent, `null` = cleared). */
function changes(
  current: Prisma.Decimal | null,
  next: string | null | undefined,
): boolean {
  if (next === undefined) return false;
  if (next === null || current === null)
    return next !== null || current !== null;
  return !current.equals(next);
}

function forbidden(
  field: string,
  key: 'errors.pricing.priceForbidden' | 'errors.pricing.costForbidden',
) {
  return new GraphQLError(t(key), { extensions: { code: 'FORBIDDEN', field } });
}
