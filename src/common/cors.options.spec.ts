import { describe, expect, it } from 'vitest';
import { corsOptions, parseCorsOrigins } from './cors.options.js';

describe('parseCorsOrigins', () => {
  it('returns an empty list when unset or blank', () => {
    expect(parseCorsOrigins(undefined)).toEqual([]);
    expect(parseCorsOrigins('')).toEqual([]);
    expect(parseCorsOrigins(' ,  , ')).toEqual([]);
  });

  it('splits, trims, and strips trailing slashes', () => {
    expect(parseCorsOrigins(' https://backoffice.example.com/ , https://web.example.com/// ')).toEqual([
      'https://backoffice.example.com',
      'https://web.example.com',
    ]);
  });
});

describe('corsOptions', () => {
  it('allows explicit comma-separated origins with credentials', () => {
    const options = corsOptions({
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://backoffice.example.com/, https://web.example.com',
    });

    expect(options.origin).toEqual(['https://backoffice.example.com', 'https://web.example.com']);
    expect(options.credentials).toBe(true);
    expect(options.methods).toEqual(['GET', 'HEAD', 'POST', 'OPTIONS']);
    expect(options.allowedHeaders).toContain('x-lang');
    expect(options.allowedHeaders).toContain('Authorization');
    expect(options.optionsSuccessStatus).toBe(204);
  });

  it('disables credentials when wildcard origin is explicitly configured', () => {
    const options = corsOptions({
      NODE_ENV: 'production',
      CORS_ORIGINS: '*',
    });

    expect(options.origin).toBe('*');
    expect(options.credentials).toBe(false);
  });

  it('denies cross-origin requests in production when CORS_ORIGINS is unset', () => {
    const options = corsOptions({
      NODE_ENV: 'production',
    });

    expect(options.origin).toBe(false);
    expect(options.credentials).toBe(false);
  });

  it('reflects the request origin in development when CORS_ORIGINS is unset', () => {
    const options = corsOptions({
      NODE_ENV: 'development',
    });

    expect(options.origin).toBe(true);
    expect(options.credentials).toBe(true);
  });
});
