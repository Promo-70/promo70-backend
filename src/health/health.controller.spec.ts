import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PERMISSION_CACHE } from '../rbac/cache/permission-cache.interface.js';
import { HealthModule } from './health.module.js';

describe('Health endpoints', () => {
  let app: INestApplication<App>;
  const prisma = { $queryRawUnsafe: vi.fn() };
  const cache = { ping: vi.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [HealthModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .useMocker((token) => (token === PERMISSION_CACHE ? cache : undefined))
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    prisma.$queryRawUnsafe.mockReset();
    cache.ping.mockReset();
  });

  it('GET /health answers 200 without touching the database or Redis', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(prisma.$queryRawUnsafe).not.toHaveBeenCalled();
    expect(cache.ping).not.toHaveBeenCalled();
  });

  it('GET /ready answers 200 when database and Redis respond', async () => {
    prisma.$queryRawUnsafe.mockResolvedValue([{ '?column?': 1 }]);
    cache.ping.mockResolvedValue({ mode: 'redis' });
    const res = await request(app.getHttpServer()).get('/ready').expect(200);
    expect(res.body).toMatchObject({
      status: 'ok',
      info: { database: { status: 'up' }, redis: { status: 'up', mode: 'redis' } },
    });
  });

  it('GET /ready answers 503 when the database is down, without leaking connection details', async () => {
    prisma.$queryRawUnsafe.mockRejectedValue(new Error("Can't reach database server at db.internal.example:5433"));
    cache.ping.mockResolvedValue({ mode: 'redis' });
    const res = await request(app.getHttpServer()).get('/ready').expect(503);
    expect(res.body).toMatchObject({ status: 'error', error: { database: { status: 'down' } } });
    expect(JSON.stringify(res.body)).not.toContain('db.internal.example');
  });

  it('GET /ready stays 200 when Redis is down (permissions fall back to PostgreSQL), without leaking connection details', async () => {
    prisma.$queryRawUnsafe.mockResolvedValue([{ '?column?': 1 }]);
    cache.ping.mockRejectedValue(new Error('connect ECONNREFUSED redis.internal.example:6379'));
    const res = await request(app.getHttpServer()).get('/ready').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', info: { redis: { status: 'up', mode: 'redis', degraded: true } } });
    expect(JSON.stringify(res.body)).not.toContain('redis.internal.example');
  });
});
