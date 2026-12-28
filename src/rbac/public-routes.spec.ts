import { isPublicCoordinate, isPublicHttpRoute } from './public-routes.js';

describe('public routes', () => {
  it('treats HEAD like GET so probes using HEAD stay public', () => {
    expect(isPublicHttpRoute('HEAD', '/health')).toBe(true);
    expect(isPublicHttpRoute('head', '/ready?probe=1')).toBe(true);
    expect(isPublicHttpRoute('GET', '/health/')).toBe(true);
    expect(isPublicHttpRoute('POST', '/health')).toBe(false);
    expect(isPublicHttpRoute('GET', '/graphql')).toBe(false);
    expect(isPublicHttpRoute('GET', '/')).toBe(false);
  });

  it('lists the public GraphQL coordinates', () => {
    expect(isPublicCoordinate('Mutation.login')).toBe(true);
    expect(isPublicCoordinate('Query.products')).toBe(false);
  });
});
