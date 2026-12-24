/**
 * Collects the keys asked for during one turn of the event loop and loads them with a single call:
 * a minimal DataLoader (no cache) for GraphQL field resolvers that would otherwise run one query
 * per row of a list (N+1). Batches are split into chunks of `maxBatchSize` keys.
 */
export class Batcher<K, V> {
  private pending: Array<{
    key: K;
    resolve: (value: V) => void;
    reject: (error: unknown) => void;
  }> = [];

  constructor(
    private readonly loadMany: (keys: K[]) => Promise<Map<K, V>>,
    private readonly missing: V,
    private readonly maxBatchSize = 500,
    private readonly schedule: (fn: () => void) => void = (fn) => {
      setImmediate(fn);
    },
  ) {}

  load(key: K): Promise<V> {
    return new Promise<V>((resolve, reject) => {
      this.pending.push({ key, resolve, reject });
      if (this.pending.length === 1) this.schedule(() => void this.dispatch());
    });
  }

  private async dispatch(): Promise<void> {
    const batch = this.pending;
    this.pending = [];
    const keys = [...new Set(batch.map((b) => b.key))];
    const chunks: K[][] = [];
    for (let i = 0; i < keys.length; i += this.maxBatchSize) {
      chunks.push(keys.slice(i, i + this.maxBatchSize));
    }
    try {
      const results = await Promise.all(chunks.map((c) => this.loadMany(c)));
      for (const b of batch) {
        const found = results.find((r) => r.has(b.key));
        b.resolve(found ? found.get(b.key)! : this.missing);
      }
    } catch (error) {
      for (const b of batch) b.reject(error);
    }
  }
}
