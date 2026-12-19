import type { PermissionCache } from './permission-cache.interface.js';

interface CacheEntry {
  codes: Set<string>;
  expiresAt: number;
}

/**
 * In-memory `PermissionCache` used in local development when `REDIS_URL` is not configured.
 */
export class MemoryPermissionCache implements PermissionCache {
  private readonly entries = new Map<string, CacheEntry>();
  private version = 1;

  constructor(private readonly now: () => number = () => Date.now()) {}

  private key(userKey: string): string {
    return `rbac:v${this.version}:user:${userKey}`;
  }

  get(userKey: string): Promise<Set<string> | null> {
    const k = this.key(userKey);
    const entry = this.entries.get(k);
    if (!entry) return Promise.resolve(null);
    if (this.now() >= entry.expiresAt) {
      this.entries.delete(k);
      return Promise.resolve(null);
    }
    return Promise.resolve(new Set(entry.codes));
  }

  set(userKey: string, codes: Iterable<string>, ttlSeconds: number): Promise<void> {
    const expiresAt = this.now() + ttlSeconds * 1000;
    this.entries.set(this.key(userKey), { codes: new Set(codes), expiresAt });
    return Promise.resolve();
  }

  invalidateUser(publicId: string): Promise<void> {
    this.entries.delete(this.key(publicId));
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
