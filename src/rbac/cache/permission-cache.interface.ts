export const PERMISSION_CACHE = Symbol('PERMISSION_CACHE');

export interface PermissionCache {
  /** Returns cached permission codes for `userKey`, or `null` on a cache miss. */
  get(userKey: string): Promise<Set<string> | null>;

  /** Stores effective permission codes for `userKey` with a TTL in seconds. */
  set(userKey: string, codes: Iterable<string>, ttlSeconds: number): Promise<void>;

  /** Removes a single user's cached permissions (used after assignRole / revokeRole). */
  invalidateUser(publicId: string): Promise<void>;

  /** Bumps the cache version so all users reload permissions (used after role permission or active-state changes). */
  invalidateAll(): Promise<void>;

  /** Health probe used by `GET /ready`. Throws if the backing store is unreachable. */
  ping(): Promise<{ mode: 'redis' | 'memory' }>;
}
