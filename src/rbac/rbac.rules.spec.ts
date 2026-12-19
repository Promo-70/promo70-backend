import { GENERATED_RULES } from './generated/rules.js';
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
});
