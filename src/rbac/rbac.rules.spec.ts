import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildSchema, getNamedType, isObjectType } from 'graphql';
import { GENERATED_FIELD_RULES, GENERATED_RULES } from './generated/rules.js';
import { PUBLIC_COORDINATES } from './public-routes.js';
import { mergeRules } from './rbac.types.js';
import { MANUAL_RULES } from './rules.js';

describe('mergeRules', () => {
  const pub = new Set(['Mutation.login', 'Query.searchByCode']);

  it('combines non-overlapping generated and manual rules', () => {
    const merged = mergeRules(
      { 'Query.carBrands': ['vehicles.carBrand.read'] },
      { 'Query.products': ['catalog.product.read'] },
      pub,
    );
    expect(merged.get('Query.carBrands')).toEqual(['vehicles.carBrand.read']);
    expect(merged.get('Query.products')).toEqual(['catalog.product.read']);
  });

  it('merges the real GENERATED_RULES, MANUAL_RULES, and PUBLIC_COORDINATES with zero conflicts', () => {
    const merged = mergeRules(GENERATED_RULES, MANUAL_RULES, PUBLIC_COORDINATES);
    expect(merged.get('Query.carBrands')).toEqual(['vehicles.carBrand.read']);
    expect(merged.get('Mutation.createManufacturer')).toEqual(['catalog.manufacturer.create']);
    expect(merged.get('Query.products')).toEqual(['catalog.product.read']);
    expect(merged.get('Mutation.createPriceList')).toEqual(['pricing.priceList.create']);
  });

  it('throws if generated and manual maps define the same coordinate', () => {
    expect(() =>
      mergeRules(
        { 'Query.products': ['catalog.product.read'] },
        { 'Query.products': ['catalog.product.read'] },
        pub,
      ),
    ).toThrow(/GENERATED_RULES and MANUAL_RULES/);
  });

  it('throws if a rule overlaps PUBLIC_COORDINATES', () => {
    expect(() =>
      mergeRules({ 'Mutation.login': ['auth.login'] }, {}, pub),
    ).toThrow(/PUBLIC_COORDINATES and GENERATED_RULES/);

    expect(() =>
      mergeRules({}, { 'Query.searchByCode': ['stock.read'] }, pub),
    ).toThrow(/PUBLIC_COORDINATES and MANUAL_RULES/);
  });

  it('applies inverse relation defaults unless a manual or public entry exists', () => {
    const merged = mergeRules(
      {},
      { 'User.auditLogs': ['audit.log.read'] },
      pub,
      {
        'User.auditLogs': ['security.auditLog.read'],
        'Partner.sales': ['sales.sale.read'],
      },
    );
    expect(merged.get('User.auditLogs')).toEqual(['audit.log.read']);
    expect(merged.get('Partner.sales')).toEqual(['sales.sale.read']);
  });

  it('guards inverse relations into other modules and keeps module aggregates open', () => {
    const merged = mergeRules(GENERATED_RULES, MANUAL_RULES, PUBLIC_COORDINATES, GENERATED_FIELD_RULES);
    // Lists reached from another entity need the list's read permission (RF-04).
    expect(merged.get('Partner.sales')).toEqual(['sales.sale.read']);
    expect(merged.get('User.salesAsSeller')).toEqual(['sales.sale.read']);
    expect(merged.get('User.auditLogs')).toEqual(['audit.log.read']);
    expect(merged.get('Sale.invoices')).toEqual(['billing.invoice.read']);
    expect(merged.get('Product.saleLines')).toEqual(['sales.saleLine.read']);
    // An order's own lines and reservations come with the order its module hands out.
    expect(merged.has('Sale.saleLines')).toBe(false);
    expect(merged.has('Sale.stockReservations')).toBe(false);
    expect(merged.has('Purchase.purchaseLines')).toBe(false);
  });
});

describe('audit log access (PL-03)', () => {
  it('guards every field that returns AuditLog rows with audit.log.read', () => {
    const merged = mergeRules(GENERATED_RULES, MANUAL_RULES, PUBLIC_COORDINATES);
    const schema = buildSchema(
      readFileSync(join(process.cwd(), 'schema.gql'), 'utf8'),
    );
    const coordinates: string[] = [];
    for (const type of Object.values(schema.getTypeMap())) {
      if (!isObjectType(type) || type.name.startsWith('__')) continue;
      for (const field of Object.values(type.getFields())) {
        if (getNamedType(field.type).name === 'AuditLog') {
          coordinates.push(`${type.name}.${field.name}`);
        }
      }
    }
    expect(coordinates).toContain('User.auditLogs');
    for (const coordinate of coordinates) {
      expect(merged.get(coordinate), coordinate).toEqual(['audit.log.read']);
    }
  });
});
