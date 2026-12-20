import { ConfigService } from '@nestjs/config';
import type { AuditActor, AuditRecorder } from '../common/audit.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import { Prisma } from '../generated/prisma/client.js';
import { TransactionService } from '../common/transaction.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ProductCategoryService } from './product-category.service.js';
import { ProductLinksService } from './product-links.service.js';
import { ProductService } from './product.service.js';

const ACTOR: AuditActor = { userId: 7n, traceId: 'trace-1' };
const SOURCE = 9n;

/** A fake transaction client with the delegates the catalog services touch. */
function setup(options: { sourceActive?: boolean; auditFails?: boolean } = {}) {
  const { sourceActive = true, auditFails = false } = options;
  const row = (publicId: string) => (args: { data: object; where?: object }) =>
    Promise.resolve({ id: 1n, publicId, ...args.data });
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    technicalSource: {
      findFirst: vi.fn(() =>
        Promise.resolve(sourceActive ? { id: SOURCE } : null),
      ),
    },
    car: { findUnique: vi.fn().mockResolvedValue({ id: 5n }) },
    engine: { findUnique: vi.fn().mockResolvedValue({ id: 6n }) },
    productCategory: {
      findUnique: vi.fn().mockResolvedValue({ id: 2n }),
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
    },
    unitMeasure: { findUnique: vi.fn().mockResolvedValue({ id: 3n }) },
    manufacturer: { findUnique: vi.fn().mockResolvedValue({ id: 4n }) },
    tax: { findUnique: vi.fn().mockResolvedValue({ id: 8n }) },
    product: {
      findUnique: vi.fn(),
      findUniqueOrThrow: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(row('p-1')),
      update: vi.fn(),
      delete: vi.fn(),
    },
    productAlternateCode: {
      findUnique: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
      delete: vi.fn(),
    },
    productEquivalence: {
      findUnique: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(row('eq-1')),
    },
    productCompatibility: {
      findUnique: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(row('co-1')),
      update: vi.fn(),
      count: vi.fn(),
    },
  };
  let committed = false;
  const prisma = {
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => {
      const result = await fn(tx); // a rejection here is what makes Prisma roll back
      committed = true;
      return result;
    }),
  } as unknown as PrismaService;
  const transactions = new TransactionService(prisma, new ConfigService({}));
  const audit = {
    record: vi.fn(() =>
      auditFails
        ? Promise.reject(new Error('audit log unavailable'))
        : Promise.resolve(),
    ),
  } satisfies AuditRecorder;
  return {
    tx,
    audit,
    committed: () => committed,
    links: new ProductLinksService(prisma, transactions, audit),
    products: new ProductService(prisma, transactions, audit),
    categories: new ProductCategoryService(prisma, transactions, audit),
  };
}

describe('Catalog writes: technical source (RN-02)', () => {
  it('rejects an equivalence without a source as VAL-001 REQUIRED and writes nothing', async () => {
    const { links, tx, audit } = setup();
    tx.product.findUnique.mockResolvedValue({
      id: 1n,
      oemCode: 'A',
      fitmentType: 'SPECIFIC',
      category: { determinantVariableName: null },
    });
    await expectValidationError(
      links.createEquivalence(
        { productId: 1n, equivalentProductId: 2n },
        ACTOR,
      ),
      'technicalSourceId',
      'REQUIRED',
    );
    expect(tx.productEquivalence.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects an inactive source as INVALID on create and on update', async () => {
    const { links, tx } = setup({ sourceActive: false });
    tx.product.findUnique.mockResolvedValue({
      id: 1n,
      oemCode: 'A',
      fitmentType: 'SPECIFIC',
      category: { determinantVariableName: null },
    });
    await expectValidationError(
      links.createCompatibility(
        { productId: 1n, carId: 5n, technicalSourceId: SOURCE },
        ACTOR,
      ),
      'technicalSourceId',
      'INVALID',
    );
    tx.productAlternateCode.findUnique.mockResolvedValue({
      id: 3n,
      publicId: 'ac-3',
      productId: 1n,
      alternateCode: 'X1',
      brandReference: null,
    });
    await expectValidationError(
      links.updateAlternateCode(3n, { technicalSourceId: SOURCE }, ACTOR),
      'technicalSourceId',
      'INVALID',
    );
    expect(tx.productCompatibility.create).not.toHaveBeenCalled();
    expect(tx.productAlternateCode.update).not.toHaveBeenCalled();
  });
});

describe('Catalog writes: audit log (who, when, before and after)', () => {
  it('records the old and new determinant value when a compatibility changes, with the user as verifier', async () => {
    const { links, tx, audit } = setup();
    const current = {
      id: 4n,
      publicId: 'co-4',
      productId: 1n,
      carId: 5n,
      engineId: null,
      determinantVariableValue: 'Delantera',
      verifiedBy: 2n,
    };
    tx.productCompatibility.findUnique.mockResolvedValue(current);
    tx.product.findUniqueOrThrow.mockResolvedValue({
      category: { determinantVariableName: 'Posición' },
    });
    const updated = {
      ...current,
      determinantVariableValue: 'Trasera',
      verifiedBy: ACTOR.userId,
    };
    tx.productCompatibility.update.mockResolvedValue(updated);

    await expect(
      links.updateCompatibility(
        4n,
        { determinantVariableValue: 'Trasera' },
        ACTOR,
      ),
    ).resolves.toBe(updated);
    expect(tx.$queryRaw).toHaveBeenCalled(); // row locked before reading the "before" value
    expect(tx.productCompatibility.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          determinantVariableValue: 'Trasera',
          verifiedBy: 7n,
        }),
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      {
        action: 'UPDATE',
        entityName: 'ProductCompatibility',
        entityPublicId: 'co-4',
        oldValues: current,
        newValues: updated,
      },
      tx,
    );
  });

  it('records the full row and no new value when a link is deleted', async () => {
    const { links, tx, audit } = setup();
    const current = {
      id: 3n,
      publicId: 'ac-3',
      productId: 1n,
      alternateCode: 'X1',
      brandReference: 'TRW',
    };
    tx.productAlternateCode.findUnique.mockResolvedValue(current);
    await links.deleteAlternateCode(3n, ACTOR);
    expect(tx.productAlternateCode.delete).toHaveBeenCalledWith({
      where: { id: 3n },
    });
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      {
        action: 'DELETE',
        entityName: 'ProductAlternateCode',
        entityPublicId: 'ac-3',
        oldValues: current,
        newValues: null,
      },
      tx,
    );
  });

  it('records the new product on create and both versions on update', async () => {
    const { products, tx, audit } = setup();
    const created = await products.create(
      {
        categoryId: 2n,
        unitMeasureId: 3n,
        manufacturerId: 4n,
        oemCode: 'oem-1',
        internalSku: 'sku-1',
        name: 'Filtro',
        priceUsd: '10',
      },
      ACTOR,
    );
    expect(audit.record).toHaveBeenLastCalledWith(
      ACTOR,
      expect.objectContaining({
        action: 'CREATE',
        entityName: 'Product',
        entityPublicId: 'p-1',
        newValues: created,
      }),
      tx,
    );

    const before = { ...created, fitmentType: 'SPECIFIC', name: 'Filtro' };
    const after = { ...before, name: 'Filtro de aceite' };
    tx.product.findUnique.mockResolvedValue(before);
    tx.product.update.mockResolvedValue(after);
    await products.update(1n, { name: 'Filtro de aceite' }, ACTOR);
    expect(audit.record).toHaveBeenLastCalledWith(
      ACTOR,
      {
        action: 'UPDATE',
        entityName: 'Product',
        entityPublicId: 'p-1',
        oldValues: before,
        newValues: after,
      },
      tx,
    );
  });

  it('rolls the change back when the audit entry cannot be written', async () => {
    const { links, tx, committed } = setup({ auditFails: true });
    tx.product.findUnique.mockResolvedValue({
      id: 1n,
      oemCode: 'A',
      fitmentType: 'SPECIFIC',
      category: { determinantVariableName: null },
    });
    await expect(
      links.createEquivalence(
        { productId: 1n, equivalentProductId: 2n, technicalSourceId: SOURCE },
        ACTOR,
      ),
    ).rejects.toThrow('audit log unavailable');
    expect(tx.productEquivalence.create).toHaveBeenCalled();
    expect(committed()).toBe(false);
  });
});

describe('Catalog writes: price and cost need their own permission (GC-01)', () => {
  const current = {
    id: 1n,
    publicId: 'p-1',
    fitmentType: 'SPECIFIC',
    priceUsd: new Prisma.Decimal('10.00'),
    costUsd: new Prisma.Decimal('4.00'),
  };
  const noPricing = { price: false, cost: false };

  it('rejects a new price or a new cost from a user without pricing permissions, naming the field', async () => {
    const { products, tx } = setup();
    tx.product.findUnique.mockResolvedValue(current);
    for (const [input, field] of [
      [{ priceUsd: '12.00' }, 'priceUsd'],
      [{ costUsd: '5.00' }, 'costUsd'],
    ] as const) {
      const error = await products
        .update(1n, input, ACTOR, noPricing)
        .catch((e: unknown) => e);
      expect((error as { extensions: unknown }).extensions).toMatchObject({
        code: 'FORBIDDEN',
        field,
      });
    }
    expect(tx.product.update).not.toHaveBeenCalled();
  });

  it('lets the same user send the values the product already has, and change other fields', async () => {
    const { products, tx } = setup();
    tx.product.findUnique.mockResolvedValue(current);
    tx.product.update.mockResolvedValue({ ...current, name: 'Nuevo' });
    await products.update(
      1n,
      { priceUsd: '10', costUsd: '4', name: 'Nuevo' },
      ACTOR,
      noPricing,
    );
    expect(tx.product.update).toHaveBeenCalled();
  });

  it('lets a user with pricing.price.update change the price', async () => {
    const { products, tx } = setup();
    tx.product.findUnique.mockResolvedValue(current);
    tx.product.update.mockResolvedValue({
      ...current,
      priceUsd: new Prisma.Decimal('12'),
    });
    await products.update(1n, { priceUsd: '12.00' }, ACTOR, {
      price: true,
      cost: false,
    });
    expect(tx.product.update).toHaveBeenCalled();
  });
});

describe('Catalog writes: warranty coverage of a category needs parameter permission (PL-17)', () => {
  const category = {
    id: 2n,
    publicId: 'c-2',
    parentId: null,
    name: 'Frenos',
    slug: 'frenos',
    warrantyCoverageDays: 30,
  };

  it('rejects a new coverage without security.systemParameter.update, naming the field, and writes nothing', async () => {
    const { categories, tx } = setup();
    tx.productCategory.findUnique.mockResolvedValue(category);
    const error = await categories
      .update(2n, { warrantyCoverageDays: 90 }, ACTOR, false)
      .catch((e: unknown) => e);
    expect((error as { extensions: unknown }).extensions).toMatchObject({
      code: 'FORBIDDEN',
      field: 'warrantyCoverageDays',
    });
    expect(tx.productCategory.update).not.toHaveBeenCalled();
  });

  it('lets that user send the current coverage and change other fields', async () => {
    const { categories, tx } = setup();
    tx.productCategory.findUnique.mockResolvedValue(category);
    tx.productCategory.update.mockResolvedValue({
      ...category,
      name: 'Frenos y discos',
    });
    await categories.update(
      2n,
      { name: 'Frenos y discos', warrantyCoverageDays: 30 },
      ACTOR,
      false,
    );
    expect(tx.productCategory.update).toHaveBeenCalled();
  });

  it('with the permission the change is saved and audited with the old and new coverage', async () => {
    const { categories, tx, audit } = setup();
    tx.productCategory.findUnique.mockResolvedValue(category);
    tx.productCategory.update.mockResolvedValue({
      ...category,
      warrantyCoverageDays: 90,
    });
    await categories.update(2n, { warrantyCoverageDays: 90 }, ACTOR, true);
    expect(audit.record).toHaveBeenCalledWith(
      ACTOR,
      expect.objectContaining({
        action: 'UPDATE',
        oldValues: expect.objectContaining({ warrantyCoverageDays: 30 }),
        newValues: expect.objectContaining({ warrantyCoverageDays: 90 }),
      }),
      tx,
    );
  });
});
