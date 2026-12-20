import type { CacheStamp, PermissionCache } from './permission-cache.interface.js';

interface CacheEntry {
  codes: Set<string>;
  expiresAt: number;
}

/**
 * In-memory `PermissionCache` used in local development when `REDIS_URL` is not configured.
 */
export class MemoryPermissionCache implements PermissionCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly generations = new Map<string, number>();
  private version = 1;

  constructor(private readonly now: () => number = () => Date.now()) {}

  stamp(publicId: string): Promise<CacheStamp> {
    return Promise.resolve(`${this.version}:${this.generations.get(publicId) ?? 0}`);
  }

  private key(publicId: string, stamp: CacheStamp): string {
    return `rbac:${stamp}:user:${publicId}`;
  }

  get(publicId: string, stamp: CacheStamp): Promise<Set<string> | null> {
    const k = this.key(publicId, stamp);
    const entry = this.entries.get(k);
    if (!entry) return Promise.resolve(null);
    if (this.now() >= entry.expiresAt) {
      this.entries.delete(k);
      return Promise.resolve(null);
    }
    return Promise.resolve(new Set(entry.codes));
  }

  async set(publicId: string, stamp: CacheStamp, codes: Iterable<string>, ttlSeconds: number): Promise<void> {
    // A stale stamp would only create an entry nobody reads: skip it.
    if (stamp !== (await this.stamp(publicId))) return;
    const expiresAt = this.now() + ttlSeconds * 1000;
    this.entries.set(this.key(publicId, stamp), { codes: new Set(codes), expiresAt });
  }

  invalidateUser(publicId: string): Promise<void> {
    for (const k of this.entries.keys()) if (k.endsWith(`:user:${publicId}`)) this.entries.delete(k);
    this.generations.set(publicId, (this.generations.get(publicId) ?? 0) + 1);
    return Promise.resolve();
  }

  invalidateAll(): Promise<void> {
    this.version++;
    this.entries.clear();
    return Promise.resolve();
  }

  ping(): Promise<{ mode: 'redis' | 'memory' }> {
    return Promise.resolve({ mode: 'memory' });
  }
}
