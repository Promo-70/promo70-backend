import { assertDevSeedAllowed } from '../../prisma/seed-dev.js';

describe('assertDevSeedAllowed', () => {
  it('refuses to run when NODE_ENV=production', () => {
    expect(() =>
      assertDevSeedAllowed({ NODE_ENV: 'production', DEV_SEED_PASSWORD: 'secret' }),
    ).toThrow(/NODE_ENV=production/);
  });

  it('requires DEV_SEED_PASSWORD to be set and non-empty', () => {
    expect(() => assertDevSeedAllowed({ NODE_ENV: 'development' })).toThrow(/DEV_SEED_PASSWORD/);
    expect(() => assertDevSeedAllowed({ NODE_ENV: 'development', DEV_SEED_PASSWORD: '   ' })).toThrow(/DEV_SEED_PASSWORD/);
  });

  it('returns the trimmed password outside production', () => {
    expect(assertDevSeedAllowed({ NODE_ENV: 'development', DEV_SEED_PASSWORD: '  clave-1  ' })).toBe('clave-1');
  });
});
