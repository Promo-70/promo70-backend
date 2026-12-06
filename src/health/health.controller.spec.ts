import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { HealthModule } from './health.module.js';

describe('Health endpoints', () => {
  let app: INestApplication<App>;
  const prisma = { $queryRawUnsafe: vi.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [HealthModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    prisma.$queryRawUnsafe.mockReset();
  });

  it('GET /health answers 200 without touching the database', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(prisma.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it('GET /ready answers 200 when the database responds', async () => {
    prisma.$queryRawUnsafe.mockResolvedValue([{ '?column?': 1 }]);
    const res = await request(app.getHttpServer()).get('/ready').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', info: { database: { status: 'up' } } });
  });

  it('GET /ready answers 503 when the database is down, without leaking connection details', async () => {
    prisma.$queryRawUnsafe.mockRejectedValue(new Error("Can't reach database server at db.internal.example:5433"));
    const res = await request(app.getHttpServer()).get('/ready').expect(503);
    expect(res.body).toMatchObject({ status: 'error', error: { database: { status: 'down' } } });
    expect(JSON.stringify(res.body)).not.toContain('db.internal.example');
  });
});
