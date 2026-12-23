/**
 * Single source of truth for operations and routes that do not require sign-in.
 * GraphQL entries use schema coordinates (`Type.field`); REST entries use HTTP method + path.
 */
export const PUBLIC_COORDINATES: ReadonlySet<string> = new Set([
  // Auth
  'Mutation.register',
  'Mutation.verifyEmail',
  'Mutation.resendVerificationEmail',
  'Mutation.requestPasswordReset',
  'Mutation.resetPassword',
  'Mutation.login',
  'Mutation.refreshToken',

  // Public stock search (SE-01)
  'Query.searchByCode',
  'Query.searchByVehicle',
  'Query.vehicleBrands',
  'Query.vehicleModels',
  'Query.vehicleYears',

  // Official rate shown next to prices (GC-01)
  'Query.currentRate',

  // Price of a part in both currencies (GC-02)
  'Query.productPrice',

  // Parts assistant, for visitors and customers (SE-02)
  'Query.askAssistant',
  'Mutation.confirmAssistantCandidate',

  // Public promotions and business contact (SC-03)
  'Query.activePromotions',
  'Query.businessContact',
]);

/**
 * Public operations that still read the user when a token is sent (for example, to apply the customer's
 * price list). Without a token they run as a visitor; an invalid or expired token is UNAUTHENTICATED.
 */
export const OPTIONAL_AUTH_COORDINATES: ReadonlySet<string> = new Set([
  'Query.productPrice',
  'Query.askAssistant',
  'Mutation.confirmAssistantCandidate',
]);

export interface PublicHttpRoute {
  readonly method: string;
  readonly path: string;
}

export const PUBLIC_HTTP_ROUTES: readonly PublicHttpRoute[] = [
  { method: 'GET', path: '/' },
  { method: 'GET', path: '/health' },
  { method: 'GET', path: '/ready' },
];

export function isPublicCoordinate(coordinate: string): boolean {
  return PUBLIC_COORDINATES.has(coordinate);
}

export function isPublicHttpRoute(method: string, url: string): boolean {
  // HEAD is served by the GET handler (probes often use it).
  const upper = method.toUpperCase();
  const normalizedMethod = upper === 'HEAD' ? 'GET' : upper;
  const rawPath = url.split('?')[0] || '/';
  const normalizedPath =
    rawPath.length > 1 && rawPath.endsWith('/')
      ? rawPath.slice(0, -1)
      : rawPath;
  return PUBLIC_HTTP_ROUTES.some(
    (route) =>
      route.method === normalizedMethod && route.path === normalizedPath,
  );
}
