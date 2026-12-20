import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditEntry,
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
import { optionalText } from '../common/input.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  alternateCodeData,
  compatibilityTarget,
  determinantValue,
  equivalencePair,
  present,
} from './catalog.rules.js';
import type {
  ProductAlternateCodeCreateInput,
  ProductAlternateCodeUpdateInput,
  ProductCompatibilityCreateInput,
  ProductCompatibilityUpdateInput,
  ProductEquivalenceCreateInput,
  ProductEquivalenceUpdateInput,
} from './catalog.types.js';

/**
 * What ties a product to codes, other products and vehicles. Every link needs an active technical
 * source (RN-02), records the user who made it, and every write runs in one transaction with its
 * audit entry (who, when, before and after): if the entry cannot be written, the change is rolled back.
 */
@Injectable()
export class ProductLinksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  // ---------- alternate codes ----------

  alternateCodes(productId: bigint) {
    return db(() =>
      this.prisma.productAlternateCode.findMany({
        where: { productId },
        orderBy: [{ alternateCode: 'asc' }, { id: 'asc' }],
      }),
    );
  }

  createAlternateCode(
    input: ProductAlternateCodeCreateInput,
    actor: AuditActor,
  ) {
    return this.transactions.run(async (tx) => {
      const product = await findProduct(
        tx,
        present('productId', input.productId, true)!,
      );
      const technicalSourceId = await activeSource(
        tx,
        input.technicalSourceId,
        true,
      );
      const data = alternateCodeData(input, product.oemCode, true);
      await checkAlternateCode(
        tx,
        null,
        product.id,
        data.alternateCode!,
        data.brandReference ?? null,
      );
      const created = await tx.productAlternateCode.create({
        data: {
          productId: product.id,
          alternateCode: data.alternateCode!,
          brandReference: data.brandReference ?? null,
          technicalSourceId: technicalSourceId!,
          createdBy: actor.userId,
        },
      });
      await this.record(tx, actor, 'ProductAlternateCode', null, created);
      return created;
    });
  }

  updateAlternateCode(
    id: bigint,
    input: ProductAlternateCodeUpdateInput,
    actor: AuditActor,
  ) {
    return this.transactions.run(async (tx) => {
      await lockRow(tx, 'ProductAlternateCode', id);
      const current = await tx.productAlternateCode.findUnique({
        where: { id },
      });
      if (!current) throw notFoundError();
      const product = await tx.product.findUniqueOrThrow({
        where: { id: current.productId },
        select: { oemCode: true },
      });
      const technicalSourceId = await activeSource(
        tx,
        input.technicalSourceId,
        false,
      );
      const data = alternateCodeData(input, product.oemCode, false);
      const brandReference =
        data.brandReference === undefined
          ? current.brandReference
          : data.brandReference;
      await checkAlternateCode(
        tx,
        id,
        current.productId,
        data.alternateCode ?? current.alternateCode,
        brandReference,
      );
      const updated = await tx.productAlternateCode.update({
        where: { id },
        data: { ...data, technicalSourceId },
      });
      await this.record(tx, actor, 'ProductAlternateCode', current, updated);
      return updated;
    });
  }

  deleteAlternateCode(id: bigint, actor: AuditActor) {
    return this.transactions.run(async (tx) => {
      await lockRow(tx, 'ProductAlternateCode', id);
      const current = await tx.productAlternateCode.findUnique({
        where: { id },
      });
      if (!current) throw notFoundError();
      await tx.productAlternateCode.delete({ where: { id } });
      await this.record(tx, actor, 'ProductAlternateCode', current, null);
      return current;
    });
  }

  // ---------- equivalences ----------

  /** Equivalences where the product is on either side. */
  equivalences(productId: bigint) {
    return db(() =>
      this.prisma.productEquivalence.findMany({
        where: { OR: [{ productId }, { equivalentProductId: productId }] },
        orderBy: { id: 'asc' },
      }),
    );
  }

  createEquivalence(input: ProductEquivalenceCreateInput, actor: AuditActor) {
    return this.transactions.run(async (tx) => {
      const pair = equivalencePair(input.productId, input.equivalentProductId);
      await findProduct(tx, pair.productId);
      await mustExist(
        'equivalentProductId',
        tx.product.findUnique({
          where: { id: pair.equivalentProductId },
          select: { id: true },
        }),
      );
      const technicalSourceId = await activeSource(
        tx,
        input.technicalSourceId,
        true,
      );
      const isBidirectional =
        present('isBidirectional', input.isBidirectional, false) ?? true;
      await checkEquivalence(
        tx,
        null,
        pair.productId,
        pair.equivalentProductId,
        isBidirectional,
      );
      const created = await tx.productEquivalence.create({
        data: {
          ...pair,
          technicalSourceId: technicalSourceId!,
          isBidirectional,
          notes: optionalText('notes', input.notes, 10_000) ?? null,
          createdBy: actor.userId,
        },
      });
      await this.record(tx, actor, 'ProductEquivalence', null, created);
      return created;
    });
  }

  updateEquivalence(
    id: bigint,
    input: ProductEquivalenceUpdateInput,
    actor: AuditActor,
  ) {
    return this.transactions.run(async (tx) => {
      await lockRow(tx, 'ProductEquivalence', id);
      const current = await tx.productEquivalence.findUnique({ where: { id } });
      if (!current) throw notFoundError();
      const technicalSourceId = await activeSource(
        tx,
        input.technicalSourceId,
        false,
      );
      const isBidirectional = present(
        'isBidirectional',
        input.isBidirectional,
        false,
      );
      if (isBidirectional && !current.isBidirectional) {
        await checkEquivalence(
          tx,
          id,
          current.productId,
          current.equivalentProductId,
          true,
        );
      }
      const updated = await tx.productEquivalence.update({
        where: { id },
        data: {
          technicalSourceId,
          isBidirectional,
          notes: optionalText('notes', input.notes, 10_000),
        },
      });
      await this.record(tx, actor, 'ProductEquivalence', current, updated);
      return updated;
    });
  }

  deleteEquivalence(id: bigint, actor: AuditActor) {
    return this.transactions.run(async (tx) => {
      await lockRow(tx, 'ProductEquivalence', id);
      const current = await tx.productEquivalence.findUnique({ where: { id } });
      if (!current) throw notFoundError();
      await tx.productEquivalence.delete({ where: { id } });
      await this.record(tx, actor, 'ProductEquivalence', current, null);
      return current;
    });
  }

  // ---------- compatibilities ----------

  compatibilities(
    productId: bigint,
    skip?: number | null,
    take?: number | null,
  ) {
    return db(() =>
      this.prisma.productCompatibility.findMany({
        where: { productId },
        orderBy: { id: 'asc' },
        ...page(skip, take),
      }),
    );
  }

  createCompatibility(
    input: ProductCompatibilityCreateInput,
    actor: AuditActor,
  ) {
    return this.transactions.run(async (tx) => {
      const product = await findProduct(
        tx,
        present('productId', input.productId, true)!,
      );
      if (product.fitmentType !== 'SPECIFIC')
        throw validationError('productId', 'INVALID');
      const target = compatibilityTarget(input.carId, input.engineId);
      if (target.carId != null) {
        await mustExist(
          'carId',
          tx.car.findUnique({
            where: { id: target.carId },
            select: { id: true },
          }),
        );
      } else {
        await mustExist(
          'engineId',
          tx.engine.findUnique({
            where: { id: target.engineId! },
            select: { id: true },
          }),
        );
      }
      const technicalSourceId = await activeSource(
        tx,
        input.technicalSourceId,
        true,
      );
      const value = determinantValue(
        input.determinantVariableValue,
        product.category.determinantVariableName,
      );
      await checkCompatibility(tx, null, product.id, target, value);
      const created = await tx.productCompatibility.create({
        data: {
          productId: product.id,
          ...target,
          technicalSourceId: technicalSourceId!,
          determinantVariableValue: value,
          notes: optionalText('notes', input.notes, 10_000) ?? null,
          verifiedBy: actor.userId,
        },
      });
      await this.record(tx, actor, 'ProductCompatibility', null, created);
      return created;
    });
  }

  /** Whoever changes a compatibility becomes the user who verified it. */
  updateCompatibility(
    id: bigint,
    input: ProductCompatibilityUpdateInput,
    actor: AuditActor,
  ) {
    return this.transactions.run(async (tx) => {
      await lockRow(tx, 'ProductCompatibility', id);
      const current = await tx.productCompatibility.findUnique({
        where: { id },
      });
      if (!current) throw notFoundError();
      const technicalSourceId = await activeSource(
        tx,
        input.technicalSourceId,
        false,
      );
      let value: string | null | undefined;
      if (input.determinantVariableValue !== undefined) {
        const product = await tx.product.findUniqueOrThrow({
          where: { id: current.productId },
          select: { category: { select: { determinantVariableName: true } } },
        });
        value = determinantValue(
          input.determinantVariableValue,
          product.category.determinantVariableName,
        );
        await checkCompatibility(
          tx,
          id,
          current.productId,
          { carId: current.carId, engineId: current.engineId },
          value,
        );
      }
      const updated = await tx.productCompatibility.update({
        where: { id },
        data: {
          technicalSourceId,
          determinantVariableValue: value,
          notes: optionalText('notes', input.notes, 10_000),
          verifiedBy: actor.userId,
        },
      });
      await this.record(tx, actor, 'ProductCompatibility', current, updated);
      return updated;
    });
  }

  deleteCompatibility(id: bigint, actor: AuditActor) {
    return this.transactions.run(async (tx) => {
      await lockRow(tx, 'ProductCompatibility', id);
      const current = await tx.productCompatibility.findUnique({
        where: { id },
      });
      if (!current) throw notFoundError();
      await tx.productCompatibility.delete({ where: { id } });
      await this.record(tx, actor, 'ProductCompatibility', current, null);
      return current;
    });
  }

  /** CREATE when there is no "before", DELETE when there is no "after", UPDATE otherwise. */
  private record(
    tx: Tx,
    actor: AuditActor,
    entityName: AuditEntry['entityName'],
    before: { publicId: string } | null,
    after: { publicId: string } | null,
  ) {
    const action =
      before == null ? 'CREATE' : after == null ? 'DELETE' : 'UPDATE';
    const entityPublicId = (after ?? before)!.publicId;
    return this.audit.record(
      actor,
      {
        action,
        entityName,
        entityPublicId,
        oldValues: before,
        newValues: after,
      },
      tx,
    );
  }
}

// ---------- checks ----------

function findProduct(tx: Tx, id: bigint) {
  return mustExist(
    'productId',
    tx.product.findUnique({
      where: { id },
      select: {
        id: true,
        oemCode: true,
        fitmentType: true,
        category: { select: { determinantVariableName: true } },
      },
    }),
  );
}

/** An active (published, control queries passed) technical source; required on create, optional on update. */
async function activeSource(
  tx: Tx,
  id: bigint | null | undefined,
  create: boolean,
): Promise<bigint | undefined> {
  const sourceId = present('technicalSourceId', id, create);
  if (sourceId === undefined) return undefined;
  await mustExist(
    'technicalSourceId',
    tx.technicalSource.findFirst({
      where: { id: sourceId, isActive: true },
      select: { id: true },
    }),
  );
  return sourceId;
}

async function checkAlternateCode(
  tx: Tx,
  id: bigint | null,
  productId: bigint,
  alternateCode: string,
  brandReference: string | null,
) {
  const taken = await tx.productAlternateCode.findFirst({
    where: {
      productId,
      alternateCode,
      brandReference,
      NOT: id == null ? undefined : { id },
    },
    select: { id: true },
  });
  if (taken)
    throw conflictError(
      'alternateCode',
      t('errors.catalog.alternateCodeTaken'),
    );
}

/** The same direction can exist once; the reverse direction too, unless either one works both ways. */
async function checkEquivalence(
  tx: Tx,
  id: bigint | null,
  productId: bigint,
  equivalentProductId: bigint,
  isBidirectional: boolean,
) {
  const others = id == null ? undefined : { id };
  const same = await tx.productEquivalence.findFirst({
    where: { productId, equivalentProductId, NOT: others },
    select: { id: true },
  });
  const reverse = await tx.productEquivalence.findFirst({
    where: {
      productId: equivalentProductId,
      equivalentProductId: productId,
      NOT: others,
    },
    select: { isBidirectional: true },
  });
  if (same || (reverse && (reverse.isBidirectional || isBidirectional))) {
    throw conflictError(
      'equivalentProductId',
      t('errors.catalog.equivalenceExists'),
    );
  }
}

async function checkCompatibility(
  tx: Tx,
  id: bigint | null,
  productId: bigint,
  target: { carId: bigint | null; engineId: bigint | null },
  determinantVariableValue: string | null,
) {
  const taken = await tx.productCompatibility.findFirst({
    where: {
      productId,
      ...target,
      determinantVariableValue,
      NOT: id == null ? undefined : { id },
    },
    select: { id: true },
  });
  if (taken)
    throw conflictError(
      target.carId != null ? 'carId' : 'engineId',
      t('errors.catalog.compatibilityExists'),
    );
}
