import { describe, expect, it, vi } from 'vitest';
import { Batcher } from './batcher.js';

describe('Batcher', () => {
  it('loads the keys asked for in the same turn with one call, deduplicated', async () => {
    const loadMany = vi.fn(
      async (keys: bigint[]) => new Map(keys.map((k) => [k, k * 2n])),
    );
    const batcher = new Batcher<bigint, bigint>(loadMany, 0n);
    const results = await Promise.all([
      batcher.load(1n),
      batcher.load(2n),
      batcher.load(1n),
    ]);
    expect(results).toEqual([2n, 4n, 2n]);
    expect(loadMany).toHaveBeenCalledTimes(1);
    expect(loadMany).toHaveBeenCalledWith([1n, 2n]);

    expect(await batcher.load(3n)).toBe(6n);
    expect(loadMany).toHaveBeenCalledTimes(2);
  });

  it('answers the missing value for keys the loader did not return and splits large batches', async () => {
    const loadMany = vi.fn(
      async (keys: number[]) =>
        new Map(keys.filter((k) => k % 2 === 0).map((k) => [k, true])),
    );
    const batcher = new Batcher<number, boolean>(loadMany, false, 2);
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((k) => batcher.load(k)),
    );
    expect(results).toEqual([false, true, false, true, false]);
    expect(loadMany.mock.calls).toEqual([[[1, 2]], [[3, 4]], [[5]]]);
  });

  it('rejects every waiting load when the loader fails', async () => {
    const batcher = new Batcher<number, boolean>(async () => {
      throw new Error('db down');
    }, false);
    await expect(
      Promise.all([batcher.load(1), batcher.load(2)]),
    ).rejects.toThrow('db down');
  });
});
