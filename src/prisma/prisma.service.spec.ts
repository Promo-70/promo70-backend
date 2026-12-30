import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { PrismaService } from './prisma.service.js';

function build() {
  const config = {
    getOrThrow: () => 'postgresql://user:pass@localhost:5432/none',
  } as unknown as ConfigService;
  const prisma = new PrismaService(config);
  const order: string[] = [];
  vi.spyOn(prisma, '$disconnect').mockImplementation(async () => {
    order.push('disconnect');
  });
  return { prisma, order };
}

describe('PrismaService shutdown', () => {
  it('awaits before-disconnect hooks before disconnecting', async () => {
    const { prisma, order } = build();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    prisma.beforeDisconnect(async () => {
      await gate;
      order.push('drained');
    });

    const destroy = prisma.onApplicationShutdown();
    await Promise.resolve();
    expect(order).toEqual([]);
    release();
    await destroy;
    expect(order).toEqual(['drained', 'disconnect']);
  });

  it('still disconnects when a hook fails', async () => {
    const { prisma, order } = build();
    prisma.beforeDisconnect(async () => {
      throw new Error('boom');
    });
    await expect(prisma.onApplicationShutdown()).resolves.toBeUndefined();
    expect(order).toEqual(['disconnect']);
  });
});
