import { Controller, Module, Post } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { configureCors, parseCorsOrigins } from './cors.js';

@Controller('graphql')
class StubController {
  @Post()
  handle() {
    return { ok: true };
  }
}

@Module({ controllers: [StubController] })
class StubModule {}

describe('parseCorsOrigins', () => {
  it('allows every origin when unset or empty', () => {
    expect(parseCorsOrigins(undefined)).toBe(true);
    expect(parseCorsOrigins('')).toBe(true);
    expect(parseCorsOrigins(' , ')).toBe(true);
  });

  it('splits, trims and drops trailing slashes', () => {
    expect(parseCorsOrigins(' https://a.example.com/ ,http://localhost:5173')).toEqual([
      'https://a.example.com',
      'http://localhost:5173',
    ]);
  });
});

describe('configureCors', () => {
  let close: (() => Promise<void>) | undefined;

  afterEach(async () => {
    await close?.();
    close = undefined;
  });

  async function server(value: string | undefined) {
    const app = await NestFactory.create(StubModule, { logger: false });
    configureCors(app, value);
    await app.init();
    close = () => app.close();
    return app.getHttpServer();
  }

  const preflight = (srv: unknown, origin: string) =>
    request(srv as never)
      .options('/graphql')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization');

  it('answers the preflight for any origin when CORS_ORIGINS is unset', async () => {
    const res = await preflight(await server(undefined), 'https://any.example.com');
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('https://any.example.com');
    expect(res.headers['access-control-allow-headers']).toContain('authorization');
  });

  it('allows only the listed origins', async () => {
    const srv = await server('https://web.example.com');
    const allowed = await preflight(srv, 'https://web.example.com');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://web.example.com');

    const denied = await preflight(srv, 'https://evil.example.com');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });
});
