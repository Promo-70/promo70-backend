import { hasAnyPermission, matchesPermission } from './wildcards.js';

describe('RBAC wildcards', () => {
  it('matches exact permission codes', () => {
    expect(matchesPermission('catalog.product.read', 'catalog.product.read')).toBe(true);
    expect(matchesPermission('catalog.product.read', 'catalog.product.create')).toBe(false);
    expect(matchesPermission('', 'catalog.product.read')).toBe(false);
  });

  it('matches global wildcard * for everything', () => {
    expect(matchesPermission('*', 'catalog.product.read')).toBe(true);
    expect(matchesPermission('*', 'pricing.priceList.delete')).toBe(true);
    expect(matchesPermission('*', 'rbac.manage')).toBe(true);
  });

  it('matches module wildcard <module>.* only within that module', () => {
    expect(matchesPermission('catalog.*', 'catalog.product.read')).toBe(true);
    expect(matchesPermission('catalog.*', 'catalog.productCategory.delete')).toBe(true);
    expect(matchesPermission('catalog.*', 'pricing.priceList.read')).toBe(false);
    expect(matchesPermission('catalog.*', 'catalog2.product.read')).toBe(false);
  });

  it('matches action wildcard *.*.<action> across modules', () => {
    expect(matchesPermission('*.*.read', 'catalog.product.read')).toBe(true);
    expect(matchesPermission('*.*.read', 'pricing.priceList.read')).toBe(true);
    expect(matchesPermission('*.*.read', 'catalog.product.update')).toBe(false);
    expect(matchesPermission('*.*.read', 'rbac.manage')).toBe(false);
  });

  it('evaluates hasAnyPermission across multiple granted and required codes', () => {
    expect(hasAnyPermission(['catalog.*', 'pricing.priceList.read'], ['pricing.priceList.read'])).toBe(true);
    expect(hasAnyPermission(['*.*.read'], ['catalog.product.create', 'pricing.priceList.read'])).toBe(true);
    expect(hasAnyPermission(['*.*.read'], ['catalog.product.create'])).toBe(false);
    expect(hasAnyPermission(['*'], [])).toBe(false);
  });
});
