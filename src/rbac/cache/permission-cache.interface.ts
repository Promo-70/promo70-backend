export const PERMISSION_CACHE = Symbol('PERMISSION_CACHE');

/**
 * Opaque cache generation of one user: the global version plus that user's generation.
 * `invalidateUser` and `invalidateAll` change it, so a set made with an older stamp is never read.
 */
export type CacheStamp = string;

export interface PermissionCache {
  /** Current generation of `publicId`. Take it before reading PostgreSQL and pass it to `get` and `set`. */
  stamp(publicId: string): Promise<CacheStamp>;

  /** Returns cached permission codes for `publicId` at `stamp`, or `null` on a cache miss. */
  get(publicId: string, stamp: CacheStamp): Promise<Set<string> | null>;

  /**
   * Stores effective permission codes with a TTL in seconds under `stamp`. When an invalidation
   * happened after the stamp was taken, the entry lands under the old generation and is never read,
   * so permissions loaded before a revocation cannot come back.
   */
  set(publicId: string, stamp: CacheStamp, codes: Iterable<string>, ttlSeconds: number): Promise<void>;

  /** Moves a single user to a new generation (used after assignRole / revokeRole). */
  invalidateUser(publicId: string): Promise<void>;

  /** Bumps the global version so all users reload permissions (used after role permission or active-state changes). */
  invalidateAll(): Promise<void>;

  /** Health probe used by `GET /ready`. Throws if the backing store is unreachable. */
  ping(): Promise<{ mode: 'redis' | 'memory' }>;
}
