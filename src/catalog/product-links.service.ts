import { Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { conflictError, db, mustExist, notFoundError, page } from '../common/errors.js';
import { optionalText } from '../common/input.js';
import { validationError } from '../common/validation-error.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { alternateCodeData, compatibilityTarget, determinantValue, equivalencePair, present } from './catalog.rules.js';
import type {
  ProductAlternateCodeCreateInput,
  ProductAlternateCodeUpdateInput,
  ProductCompatibilityCreateInput,
  ProductCompatibilityUpdateInput,
  ProductEquivalenceCreateInput,
  ProductEquivalenceUpdateInput,
} from './catalog.types.js';

/**
 * What ties a product to codes, other products and vehicles. Every link needs an
 * active technical source (RN-02) and records the user who made it.
 */
@Injectable()
export class ProductLinksService {
  constructor(private readonly prisma: PrismaService) {}

  // ---------- alternate codes ----------

  alternateCodes(productId: bigint) {
    return db(() =>
      this.prisma.productAlternateCode.findMany({ where: { productId }, orderBy: [{ alternateCode: 'asc' }, { id: 'asc' }] }),
    );
  }

  async createAlternateCode(input: ProductAlternateCodeCreateInput, author: bigint) {
    const product = await this.product(present('productId', input.productId, true)!);
    const technicalSourceId = await this.source(input.technicalSourceId, true);
    const data = alternateCodeData(input, product.oemCode, true);
    await this.checkAlternateCode(null, product.id, data.alternateCode!, data.brandReference ?? null);
    return db(() =>
      this.prisma.productAlternateCode.create({
        data: { productId: product.id, alternateCode: data.alternateCode!, brandReference: data.brandReference ?? null, technicalSourceId: technicalSourceId!, createdBy: author },
      }),
    );
  }

  async updateAlternateCode(id: bigint, input: ProductAlternateCodeUpdateInput) {
    const current = await this.prisma.productAlternateCode.findUnique({ where: { id }, include: { product: { select: { oemCode: true } } } });
    if (!current) throw notFoundError();
    const technicalSourceId = await this.source(input.technicalSourceId, false);
    const data = alternateCodeData(input, current.product.oemCode, false);
    const brandReference = data.brandReference === undefined ? current.brandReference : data.brandReference;
    await this.checkAlternateCode(id, current.productId, data.alternateCode ?? current.alternateCode, brandReference);
    return db(() => this.prisma.productAlternateCode.update({ where: { id }, data: { ...data, technicalSourceId } }));
  }

  deleteAlternateCode(id: bigint) {
    return db(() => this.prisma.productAlternateCode.delete({ where: { id } }));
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

  async createEquivalence(input: ProductEquivalenceCreateInput, author: bigint) {
    const pair = equivalencePair(input.productId, input.equivalentProductId);
    await this.product(pair.productId);
    await mustExist('equivalentProductId', this.prisma.product.findUnique({ where: { id: pair.equivalentProductId }, select: { id: true } }));
    const technicalSourceId = await this.source(input.technicalSourceId, true);
    const isBidirectional = present('isBidirectional', input.isBidirectional, false) ?? true;
    await this.checkEquivalence(null, pair.productId, pair.equivalentProductId, isBidirectional);
    return db(() =>
      this.prisma.productEquivalence.create({
        data: { ...pair, technicalSourceId: technicalSourceId!, isBidirectional, notes: optionalText('notes', input.notes, 10_000) ?? null, createdBy: author },
      }),
    );
  }

  async updateEquivalence(id: bigint, input: ProductEquivalenceUpdateInput) {
    const current = await this.prisma.productEquivalence.findUnique({ where: { id } });
    if (!current) throw notFoundError();
    const technicalSourceId = await this.source(input.technicalSourceId, false);
    const isBidirectional = present('isBidirectional', input.isBidirectional, false);
    if (isBidirectional && !current.isBidirectional) {
      await this.checkEquivalence(id, current.productId, current.equivalentProductId, true);
    }
    return db(() =>
      this.prisma.productEquivalence.update({
        where: { id },
        data: { technicalSourceId, isBidirectional, notes: optionalText('notes', input.notes, 10_000) },
      }),
    );
  }

  deleteEquivalence(id: bigint) {
    return db(() => this.prisma.productEquivalence.delete({ where: { id } }));
  }

  // ---------- compatibilities ----------

  compatibilities(productId: bigint, skip?: number | null, take?: number | null) {
    return db(() =>
      this.prisma.productCompatibility.findMany({ where: { productId }, orderBy: { id: 'asc' }, ...page(skip, take) }),
    );
  }

  async createCompatibility(input: ProductCompatibilityCreateInput, author: bigint) {
    const product = await this.product(present('productId', input.productId, true)!);
    if (product.fitmentType !== 'SPECIFIC') throw validationError('productId', 'INVALID');
    const target = compatibilityTarget(input.carId, input.engineId);
    if (target.carId != null) {
      await mustExist('carId', this.prisma.car.findUnique({ where: { id: target.carId }, select: { id: true } }));
    } else {
      await mustExist('engineId', this.prisma.engine.findUnique({ where: { id: target.engineId! }, select: { id: true } }));
    }
    const technicalSourceId = await this.source(input.technicalSourceId, true);
    const value = determinantValue(input.determinantVariableValue, product.category.determinantVariableName);
    await this.checkCompatibility(null, product.id, target, value);
    return db(() =>
      this.prisma.productCompatibility.create({
        data: {
          productId: product.id,
          ...target,
          technicalSourceId: technicalSourceId!,
          determinantVariableValue: value,
          notes: optionalText('notes', input.notes, 10_000) ?? null,
          verifiedBy: author,
        },
      }),
    );
  }

  /** Whoever changes a compatibility becomes the user who verified it. */
  async updateCompatibility(id: bigint, input: ProductCompatibilityUpdateInput, author: bigint) {
    const current = await this.prisma.productCompatibility.findUnique({
      where: { id },
      include: { product: { select: { category: { select: { determinantVariableName: true } } } } },
    });
    if (!current) throw notFoundError();
    const technicalSourceId = await this.source(input.technicalSourceId, false);
    let value: string | null | undefined;
    if (input.determinantVariableValue !== undefined) {
      value = determinantValue(input.determinantVariableValue, current.product.category.determinantVariableName);
      await this.checkCompatibility(id, current.productId, { carId: current.carId, engineId: current.engineId }, value);
    }
    return db(() =>
      this.prisma.productCompatibility.update({
        where: { id },
        data: { technicalSourceId, determinantVariableValue: value, notes: optionalText('notes', input.notes, 10_000), verifiedBy: author },
      }),
    );
  }

  deleteCompatibility(id: bigint) {
    return db(() => this.prisma.productCompatibility.delete({ where: { id } }));
  }

  // ---------- checks ----------

  private product(id: bigint) {
    return mustExist(
      'productId',
      this.prisma.product.findUnique({
        where: { id },
        select: { id: true, oemCode: true, fitmentType: true, category: { select: { determinantVariableName: true } } },
      }),
    );
  }

  /** An active (published) technical source; required on create, optional on update. */
  private async source(id: bigint | null | undefined, create: boolean): Promise<bigint | undefined> {
    const sourceId = present('technicalSourceId', id, create);
    if (sourceId === undefined) return undefined;
    await mustExist('technicalSourceId', this.prisma.technicalSource.findFirst({ where: { id: sourceId, isActive: true }, select: { id: true } }));
    return sourceId;
  }

  private async checkAlternateCode(id: bigint | null, productId: bigint, alternateCode: string, brandReference: string | null) {
    const taken = await this.prisma.productAlternateCode.findFirst({
      where: { productId, alternateCode, brandReference, NOT: id == null ? undefined : { id } },
      select: { id: true },
    });
    if (taken) throw conflictError('alternateCode', t('errors.catalog.alternateCodeTaken'));
  }

  /** The same direction can exist once; the reverse direction too, unless either one works both ways. */
  private async checkEquivalence(id: bigint | null, productId: bigint, equivalentProductId: bigint, isBidirectional: boolean) {
    const others = id == null ? undefined : { id };
    const same = await this.prisma.productEquivalence.findFirst({ where: { productId, equivalentProductId, NOT: others }, select: { id: true } });
    const reverse = await this.prisma.productEquivalence.findFirst({
      where: { productId: equivalentProductId, equivalentProductId: productId, NOT: others },
      select: { isBidirectional: true },
    });
    if (same || (reverse && (reverse.isBidirectional || isBidirectional))) {
      throw conflictError('equivalentProductId', t('errors.catalog.equivalenceExists'));
    }
  }

  private async checkCompatibility(
    id: bigint | null,
    productId: bigint,
    target: { carId: bigint | null; engineId: bigint | null },
    determinantVariableValue: string | null,
  ) {
    const taken = await this.prisma.productCompatibility.findFirst({
      where: { productId, ...target, determinantVariableValue, NOT: id == null ? undefined : { id } },
      select: { id: true },
    });
    if (taken) throw conflictError(target.carId != null ? 'carId' : 'engineId', t('errors.catalog.compatibilityExists'));
  }
}
