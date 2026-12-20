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
import { validationError } from '../common/validation-error.js';
import type { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { categoryData, isCycle } from './catalog.rules.js';
import type {
  ProductCategoryCreateInput,
  ProductCategoryFilter,
  ProductCategoryUpdateInput,
} from './catalog.types.js';

/** Deepest category tree walked when checking for cycles; real trees have 3 or 4 levels. */
const MAX_DEPTH = 50;

/**
 * Product categories. Every write runs in one transaction with its audit entry (who, when, before and after).
 */
@Injectable()
export class ProductCategoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  list(
    filter: ProductCategoryFilter = {},
    skip?: number | null,
    take?: number | null,
  ) {
    return db(() =>
      this.prisma.productCategory.findMany({
        where: where(filter),
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }],
        ...page(skip, take),
      }),
    );
  }

  count(filter: ProductCategoryFilter = {}) {
    return db(() =>
      this.prisma.productCategory.count({ where: where(filter) }),
    );
  }

  get(id: bigint) {
    return db(() => this.prisma.productCategory.findUnique({ where: { id } }));
  }

  create(input: ProductCategoryCreateInput, actor: AuditActor) {
    return this.transactions.run(async (tx) => {
      const parent =
        input.parentId == null ? null : await findParent(tx, input.parentId);
      const data = categoryData(input, {
        create: true,
        parentSlug: parent?.slug,
      });
      await checkUnique(
        tx,
        null,
        data.parentId ?? null,
        data.name!,
        data.slug!,
      );
      const created = await tx.productCategory.create({
        data: data as Prisma.ProductCategoryUncheckedCreateInput,
      });
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: ENTITY,
          entityPublicId: created.publicId,
          newValues: created,
        },
        tx,
      );
      return created;
    });
  }

  /**
   * `canChangeWarranty`: the warranty coverage is a business rule (RN-11, PL-17), so changing it needs
   * security.systemParameter.update; sending the current value is not a change.
   */
  update(
    id: bigint,
    input: ProductCategoryUpdateInput,
    actor: AuditActor,
    canChangeWarranty = true,
  ) {
    const data = categoryData(input, { create: false });
    return this.transactions.run(async (tx) => {
      await lockRow(tx, ENTITY, id);
      const current = await tx.productCategory.findUnique({ where: { id } });
      if (!current) throw notFoundError();
      if (
        !canChangeWarranty &&
        data.warrantyCoverageDays != null &&
        data.warrantyCoverageDays !== current.warrantyCoverageDays
      ) {
        throw new GraphQLError(t('errors.catalog.warrantyForbidden'), {
          extensions: { code: 'FORBIDDEN', field: 'warrantyCoverageDays' },
        });
      }
      if (data.parentId != null) {
        await findParent(tx, data.parentId);
        if (isCycle(id, await chain(tx, data.parentId))) {
          throw new GraphQLError(t('errors.catalog.categoryCycle'), {
            extensions: {
              code: 'VAL-001',
              details: { field: 'parentId', reason: 'INVALID' },
            },
          });
        }
      }
      const parentId =
        data.parentId === undefined ? current.parentId : data.parentId;
      await checkUnique(
        tx,
        id,
        parentId,
        data.name ?? current.name,
        data.slug ?? current.slug,
      );
      const updated = await tx.productCategory.update({
        where: { id },
        data: { ...data, updatedAt: new Date() },
      });
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: ENTITY,
          entityPublicId: updated.publicId,
          oldValues: current,
          newValues: updated,
        },
        tx,
      );
      return updated;
    });
  }

  /** Fails with FOREIGN_KEY while products or subcategories use it; its price-list rules go with it. */
  delete(id: bigint, actor: AuditActor) {
    return this.transactions.run(async (tx) => {
      await lockRow(tx, ENTITY, id);
      const current = await tx.productCategory.findUnique({ where: { id } });
      if (!current) throw notFoundError();
      await tx.productCategory.delete({ where: { id } });
      await this.audit.record(
        actor,
        {
          action: 'DELETE',
          entityName: ENTITY,
          entityPublicId: current.publicId,
          oldValues: current,
        },
        tx,
      );
      return current;
    });
  }
}

const ENTITY = 'ProductCategory';

function findParent(tx: Tx, id: bigint) {
  return mustExist(
    'parentId',
    tx.productCategory.findUnique({
      where: { id },
      select: { id: true, slug: true },
    }),
  );
}

/** The category and its ancestors up to the root. */
async function chain(tx: Tx, id: bigint): Promise<bigint[]> {
  const ids: bigint[] = [];
  let next: bigint | null = id;
  while (next != null && ids.length < MAX_DEPTH && !ids.includes(next)) {
    ids.push(next);
    const row: { parentId: bigint | null } | null =
      await tx.productCategory.findUnique({
        where: { id: next },
        select: { parentId: true },
      });
    next = row?.parentId ?? null;
  }
  return ids;
}

async function checkUnique(
  tx: Tx,
  id: bigint | null,
  parentId: bigint | null,
  name: string,
  slug: string,
) {
  const others = { NOT: id == null ? undefined : { id } };
  const sameSlug = await tx.productCategory.findFirst({
    where: { slug, ...others },
    select: { id: true },
  });
  if (sameSlug) throw conflictError('slug', t('errors.catalog.slugTaken'));
  const sameName = await tx.productCategory.findFirst({
    where: { parentId, name: { equals: name, mode: 'insensitive' }, ...others },
    select: { id: true },
  });
  if (sameName) throw conflictError('name', t('errors.catalog.nameTaken'));
}

function where(
  filter: ProductCategoryFilter,
): Prisma.ProductCategoryWhereInput {
  const search = filter.search?.trim();
  if (filter.parentId != null && filter.rootsOnly)
    throw validationError('rootsOnly', 'INVALID');
  return {
    parentId: filter.rootsOnly ? null : (filter.parentId ?? undefined),
    isActive: filter.isActive ?? undefined,
    OR: search
      ? [
          { name: { contains: search, mode: 'insensitive' } },
          { slug: { contains: search, mode: 'insensitive' } },
        ]
      : undefined,
  };
}
