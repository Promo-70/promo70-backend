import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';

/**
 * Boots the whole app as main.ts does (helmet, CORS, rate limits, GraphQL limits) with small limits:
 * the rate-limit counters stay in memory (no Redis) so other suites and developers never share them.
 * Also regenerates schema.gql, like every suite that boots AppModule outside production.
 */
describe('App (e2e): HTTP hardening', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    Object.assign(process.env, {
      RATE_LIMIT_ENABLED: 'true',
      RATE_LIMIT_TTL: '60s',
      RATE_LIMIT_MAX: '1000',
      RATE_LIMIT_AUTH_MAX: '2',
      GRAPHQL_MAX_DEPTH: '4',
      GRAPHQL_MAX_ALIASES: '3',
      REDIS_URL: '',
      REDIS_HOST: '',
    });
    // Imported after the variables are set: ConfigModule reads them when AppModule loads.
    const { AppModule } = await import('../src/app.module.js');
    const { configureHttp } = await import('../src/app.setup.js');
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication<NestExpressApplication>();
    configureHttp(app, app.get(ConfigService));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  const gql = (query: string, variables?: Record<string, unknown>) =>
    request(app.getHttpServer()).post('/graphql').send({ query, variables });

  it('serves no template route at /', async () => {
    await request(app.getHttpServer()).get('/').expect(404);
  });

  it('sends helmet security headers and never limits the health probe', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await request(app.getHttpServer()).get('/health').expect(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
      expect(res.headers['x-powered-by']).toBeUndefined();
      expect(res.headers['x-ratelimit-limit']).toBeUndefined();
    }
  });

  it('limits sign-in attempts per address with TOO_MANY_REQUESTS', async () => {
    const LOGIN = `mutation($input: LoginInput!) { login(input: $input) { accessToken } }`;
    const input = { login: `nobody-${Date.now()}@example.com`, password: 'wrong-password' };
    for (let i = 0; i < 2; i++) {
      const res = await gql(LOGIN, { input });
      expect(res.body.errors[0].extensions.code).not.toBe('TOO_MANY_REQUESTS');
    }
    const limited = await gql(LOGIN, { input });
    expect(limited.body.errors[0].extensions).toMatchObject({
      code: 'TOO_MANY_REQUESTS',
      retryAfterSeconds: expect.any(Number),
    });
    expect(limited.headers['retry-after-auth']).toBeDefined();
  }, 60_000);

  it('rejects operations nested deeper than GRAPHQL_MAX_DEPTH before running them', async () => {
    const res = await gql('{ a { b { c { d { e } } } } }');
    expect(res.status).toBe(400);
    const messages = (res.body.errors as Array<{ message: string }>).map((e) => e.message);
    expect(messages.some((m) => /5/.test(m) && /4/.test(m))).toBe(true);
  });

  it('rejects operations with more aliases than GRAPHQL_MAX_ALIASES', async () => {
    const res = await gql(
      '{ a: currentRate { rateValue } b: currentRate { rateValue } c: currentRate { rateValue } d: currentRate { rateValue } }',
    );
    expect(res.status).toBe(400);
    expect(res.body.data).toBeUndefined();
    const messages = (res.body.errors as Array<{ message: string }>).map((e) => e.message);
    expect(messages.some((m) => /4/.test(m) && /3/.test(m))).toBe(true);
  });

  it('accepts an operation within the limits', async () => {
    const res = await gql('{ a: currentRate { rateValue } b: currentRate { effectiveDate } }');
    expect(res.status).toBe(200);
    expect(res.body.errors).toBeUndefined();
  });
});
