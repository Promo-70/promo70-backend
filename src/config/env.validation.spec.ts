import {
  DEFAULT_EMAIL_RESEND_COOLDOWN,
  DEFAULT_EMAIL_VERIFICATION_PATH,
  DEFAULT_EMAIL_VERIFICATION_TTL,
  DEFAULT_MAIL_FROM,
  DEFAULT_MAIL_PORT,
  DEFAULT_NOTIFICATIONS_SEND_RETRIES,
  DEFAULT_RBAC_CACHE_TTL,
  DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL,
  DEFAULT_REFRESH_TOKEN_TTL,
  DEFAULT_SOURCE_MAX_BYTES,
  DEFAULT_WEB_PUBLIC_URL,
  parseDurationMs,
  parseFirebaseServiceAccount,
  resolveRedisUrl,
  validateEnv,
} from './env.validation.js';

/** A fake service account: only its shape is checked, never used to sign in. */
const FIREBASE_ACCOUNT = {
  type: 'service_account',
  project_id: 'karsys-test',
  client_email: 'push@karsys-test.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nSECRET-KEY-MATERIAL\n-----END PRIVATE KEY-----\n',
};
const FIREBASE_JSON_B64 = Buffer.from(JSON.stringify(FIREBASE_ACCOUNT)).toString('base64');

const PROD_BASE = {
  NODE_ENV: 'production',
  REDIS_URL: 'redis://default:secret@redis:6379',
  MAIL_HOST: 'smtp.resend.com',
  MAIL_PORT: '465',
  MAIL_USER: 'resend',
  MAIL_PASSWORD: 're_test_password',
  MAIL_FROM: 'Karsys <no-reply@karsys.com>',
  WEB_PUBLIC_URL: 'https://app.karsys.com',
  STORAGE_BUCKET: 'karsys-files',
  STORAGE_ENDPOINT: 'https://account.r2.cloudflarestorage.com',
  STORAGE_ACCESS_KEY: 'access',
  STORAGE_SECRET_KEY: 'secret',
  FIREBASE_SERVICE_ACCOUNT_JSON: FIREBASE_JSON_B64,
};

describe('env validation', () => {
  it('allows missing REDIS_URL and MAIL_HOST outside production and applies defaults', () => {
    const result = validateEnv({ NODE_ENV: 'development' });
    expect(result.RBAC_CACHE_TTL).toBe(DEFAULT_RBAC_CACHE_TTL);
    expect(result.AUTH_REFRESH_TOKEN_TTL).toBe(DEFAULT_REFRESH_TOKEN_TTL);
    expect(result.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL).toBe(
      DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL,
    );
    expect(result.MAIL_PORT).toBe(DEFAULT_MAIL_PORT);
    expect(result.MAIL_FROM).toBe(DEFAULT_MAIL_FROM);
    expect(result.WEB_PUBLIC_URL).toBe(DEFAULT_WEB_PUBLIC_URL);
    expect(result.EMAIL_VERIFICATION_PATH).toBe(
      DEFAULT_EMAIL_VERIFICATION_PATH,
    );
    expect(result.EMAIL_VERIFICATION_TTL).toBe(DEFAULT_EMAIL_VERIFICATION_TTL);
    expect(result.EMAIL_RESEND_COOLDOWN).toBe(DEFAULT_EMAIL_RESEND_COOLDOWN);
    expect(result.REDIS_URL).toBeUndefined();
  });

  it('requires REDIS_URL and mail/web settings when NODE_ENV=production', () => {
    expect(() => validateEnv({ ...PROD_BASE, REDIS_URL: undefined })).toThrow(
      /REDIS_URL is required/,
    );
    expect(() => validateEnv({ ...PROD_BASE, MAIL_HOST: undefined })).toThrow(
      /MAIL_HOST is required/,
    );
    expect(() => validateEnv({ ...PROD_BASE, MAIL_USER: undefined })).toThrow(
      /MAIL_USER is required/,
    );
    expect(() =>
      validateEnv({ ...PROD_BASE, MAIL_PASSWORD: undefined }),
    ).toThrow(/MAIL_PASSWORD is required/);
    expect(() => validateEnv({ ...PROD_BASE, MAIL_FROM: undefined })).toThrow(
      /MAIL_FROM is required/,
    );
    expect(() =>
      validateEnv({ ...PROD_BASE, WEB_PUBLIC_URL: undefined }),
    ).toThrow(/WEB_PUBLIC_URL is required/);

    const ok = validateEnv(PROD_BASE);
    expect(ok.REDIS_URL).toBe('redis://default:secret@redis:6379');
    expect(ok.MAIL_PORT).toBe(465);
    expect(ok.WEB_PUBLIC_URL).toBe('https://app.karsys.com');
  });

  it('rejects invalid REDIS_URL schemes, MAIL_PORT, WEB_PUBLIC_URL, and RBAC_CACHE_TTL', () => {
    expect(() => validateEnv({ REDIS_URL: 'http://localhost:6379' })).toThrow(
      /redis:\/\//,
    );
    expect(() => validateEnv({ RBAC_CACHE_TTL: '0' })).toThrow(
      /RBAC_CACHE_TTL/,
    );
    expect(() => validateEnv({ RBAC_CACHE_TTL: 'abc' })).toThrow(
      /RBAC_CACHE_TTL/,
    );
    expect(() => validateEnv({ MAIL_PORT: '70000' })).toThrow(/MAIL_PORT/);
    expect(() => validateEnv({ WEB_PUBLIC_URL: 'ftp://example.com' })).toThrow(
      /WEB_PUBLIC_URL/,
    );
    expect(validateEnv({ RBAC_CACHE_TTL: '120' }).RBAC_CACHE_TTL).toBe(120);
  });

  it('validates refresh token and email verification durations', () => {
    expect(parseDurationMs('30d', 'AUTH_REFRESH_TOKEN_TTL')).toBe(
      30 * 86_400_000,
    );
    expect(parseDurationMs('90d', 'AUTH_REFRESH_TOKEN_ABSOLUTE_TTL')).toBe(
      90 * 86_400_000,
    );
    expect(() => validateEnv({ AUTH_REFRESH_TOKEN_TTL: 'invalid' })).toThrow(
      /AUTH_REFRESH_TOKEN_TTL/,
    );
    expect(() => validateEnv({ AUTH_REFRESH_TOKEN_ABSOLUTE_TTL: '0' })).toThrow(
      /AUTH_REFRESH_TOKEN_ABSOLUTE_TTL/,
    );
    expect(() =>
      validateEnv({
        AUTH_REFRESH_TOKEN_TTL: '100d',
        AUTH_REFRESH_TOKEN_ABSOLUTE_TTL: '90d',
      }),
    ).toThrow(/must not exceed/);
    expect(() => validateEnv({ EMAIL_VERIFICATION_TTL: '0' })).toThrow(
      /EMAIL_VERIFICATION_TTL/,
    );
    expect(() => validateEnv({ EMAIL_RESEND_COOLDOWN: 'nope' })).toThrow(
      /EMAIL_RESEND_COOLDOWN/,
    );

    const custom = validateEnv({
      AUTH_REFRESH_TOKEN_TTL: '7d',
      AUTH_REFRESH_TOKEN_ABSOLUTE_TTL: '30d',
      EMAIL_VERIFICATION_TTL: '12h',
      EMAIL_RESEND_COOLDOWN: '0s',
    });
    expect(custom.AUTH_REFRESH_TOKEN_TTL).toBe('7d');
    expect(custom.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL).toBe('30d');
    expect(custom.EMAIL_VERIFICATION_TTL).toBe('12h');
    expect(custom.EMAIL_RESEND_COOLDOWN).toBe('0s');
  });

  it('builds REDIS_URL from REDIS_HOST, REDIS_PORT, REDIS_USERNAME, and REDIS_PASSWORD', () => {
    expect(
      resolveRedisUrl({
        REDIS_HOST: 'promo70-redis',
        REDIS_PORT: '6380',
        REDIS_USERNAME: 'appuser',
        REDIS_PASSWORD: 'p@ss:word',
      }),
    ).toBe('redis://appuser:p%40ss%3Aword@promo70-redis:6380');
  });

  it('requires the bucket in production and its endpoint and keys once it is set (SE-04)', () => {
    expect(() =>
      validateEnv({ ...PROD_BASE, STORAGE_BUCKET: undefined }),
    ).toThrow(/STORAGE_BUCKET is required/);
    expect(() =>
      validateEnv({
        STORAGE_BUCKET: 'b',
        STORAGE_ENDPOINT: 'http://minio:9000',
      }),
    ).toThrow(/STORAGE_ACCESS_KEY is required/);
    expect(() =>
      validateEnv({ ...PROD_BASE, STORAGE_ENDPOINT: 'minio:9000' }),
    ).toThrow(/STORAGE_ENDPOINT must be an http/);
    expect(
      validateEnv({ NODE_ENV: 'development' }).STORAGE_BUCKET,
    ).toBeUndefined();
  });

  it('defaults SOURCE_MAX_BYTES to 50 MiB and rejects non-positive values', () => {
    expect(validateEnv({}).SOURCE_MAX_BYTES).toBe(DEFAULT_SOURCE_MAX_BYTES);
    expect(validateEnv({ SOURCE_MAX_BYTES: '1048576' }).SOURCE_MAX_BYTES).toBe(
      1048576,
    );
    expect(() => validateEnv({ SOURCE_MAX_BYTES: '0' })).toThrow(
      /SOURCE_MAX_BYTES/,
    );
    expect(() => validateEnv({ SOURCE_MAX_BYTES: '1.5' })).toThrow(
      /SOURCE_MAX_BYTES/,
    );
  });

  it('requires Firebase credentials in production and validates NOTIFICATIONS_SEND_RETRIES (PL-18)', () => {
    expect(validateEnv({}).NOTIFICATIONS_SEND_RETRIES).toBe(
      DEFAULT_NOTIFICATIONS_SEND_RETRIES,
    );
    expect(validateEnv({ NOTIFICATIONS_SEND_RETRIES: '0' }).NOTIFICATIONS_SEND_RETRIES).toBe(0);
    expect(() => validateEnv({ NOTIFICATIONS_SEND_RETRIES: '-1' })).toThrow(
      /NOTIFICATIONS_SEND_RETRIES/,
    );
    expect(() =>
      validateEnv({ ...PROD_BASE, FIREBASE_SERVICE_ACCOUNT_JSON: undefined }),
    ).toThrow(/FIREBASE_SERVICE_ACCOUNT_JSON/);
    expect(
      validateEnv({
        ...PROD_BASE,
        FIREBASE_SERVICE_ACCOUNT_JSON: undefined,
        FIREBASE_SERVICE_ACCOUNT_PATH: '/run/secrets/firebase.json',
      }).FIREBASE_SERVICE_ACCOUNT_PATH,
    ).toBe('/run/secrets/firebase.json');
  });

  it('validates the Firebase credentials at boot without echoing them (PL-18)', () => {
    expect(validateEnv({ FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(FIREBASE_ACCOUNT) })).toBeDefined();
    expect(parseFirebaseServiceAccount(FIREBASE_JSON_B64, 'X')).toEqual({
      projectId: 'karsys-test',
      clientEmail: 'push@karsys-test.iam.gserviceaccount.com',
      privateKey: FIREBASE_ACCOUNT.private_key.trim(),
    });
    const broken = [
      '{"private_key": "SECRET-KEY-MATERIAL", ',
      'not base64 !!! SECRET-KEY-MATERIAL',
      Buffer.from('{"private_key": "SECRET-KEY-MATERIAL"').toString('base64'),
      Buffer.from(JSON.stringify({ ...FIREBASE_ACCOUNT, client_email: '' })).toString('base64'),
    ];
    for (const value of broken) {
      let message = '';
      try {
        validateEnv({ FIREBASE_SERVICE_ACCOUNT_JSON: value });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toMatch(/^FIREBASE_SERVICE_ACCOUNT_JSON must/);
      expect(message).not.toContain('SECRET-KEY-MATERIAL');
    }
  });
});
