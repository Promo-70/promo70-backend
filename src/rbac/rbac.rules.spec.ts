import { mergeRules } from './rbac.types.js';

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
