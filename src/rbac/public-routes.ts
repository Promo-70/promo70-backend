/**
 * Single source of truth for operations and routes that do not require sign-in.
 * GraphQL entries use schema coordinates (`Type.field`); REST entries use HTTP method + path.
 */
export const PUBLIC_COORDINATES: ReadonlySet<string> = new Set([
  // Auth
  'Mutation.register',
  'Mutation.login',

  // Public stock search (SE-01)
  'Query.searchByCode',
  'Query.searchByVehicle',
  'Query.vehicleBrands',
  'Query.vehicleModels',
  'Query.vehicleYears',

  // Official rate shown next to prices (GC-01)
  'Query.currentRate',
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
  const normalizedPath = rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath;
  return PUBLIC_HTTP_ROUTES.some((route) => route.method === normalizedMethod && route.path === normalizedPath);
}
