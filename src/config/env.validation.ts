import { validateSecurity } from '../security/security.config.js';

export const DEFAULT_RBAC_CACHE_TTL = 600;
export const DEFAULT_REFRESH_TOKEN_TTL = '30d';
export const DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL = '90d';
export const DEFAULT_BACKOFFICE_IDLE_TTL = '30m';
export const DEFAULT_BACKOFFICE_ACCESS_TOKEN_TTL = '10m';
export const DEFAULT_MAIL_PORT = 587;
export const DEFAULT_MAIL_FROM = 'Karsys <no-reply@karsys.local>';
export const DEFAULT_WEB_PUBLIC_URL = 'http://localhost:5173';
export const DEFAULT_EMAIL_VERIFICATION_PATH = '/confirmar-correo';
export const DEFAULT_EMAIL_VERIFICATION_TTL = '24h';
export const DEFAULT_EMAIL_RESEND_COOLDOWN = '60s';
export const DEFAULT_PASSWORD_RESET_PATH = '/restablecer-contrasena';
export const DEFAULT_PASSWORD_RESET_TTL = '30m';
export const DEFAULT_PASSWORD_RESET_COOLDOWN = '60s';
/** Largest technical source PDF accepted (SE-04): 50 MiB. */
export const DEFAULT_SOURCE_MAX_BYTES = 50 * 1024 * 1024;
/** Largest import CSV accepted (PL-19): 10 MiB. */
export const DEFAULT_IMPORT_MAX_BYTES = 10 * 1024 * 1024;
/** Longest the import transaction may run (PL-19): 2 minutes. */
export const DEFAULT_IMPORT_TRANSACTION_TIMEOUT_MS = 120_000;
/** Maximum operations accepted in one offline sync batch (PL-01). */
export const DEFAULT_SYNC_MAX_BATCH = 100;
/** Maximum wait time (ms) for AI receipt extraction before falling back to manual entry (AF-04). */
export const DEFAULT_RECEIPT_EXTRACTION_TIMEOUT_MS = 10_000;
/** Default retry attempts for transient FCM push errors (PL-18). */
export const DEFAULT_NOTIFICATIONS_SEND_RETRIES = 3;

const DURATION_UNITS_MS: Record<string, number> = {
  ms: 1,
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

/** Parses a duration string (e.g. "30d", "1h", "60s") or ms number into milliseconds. */
export function parseDurationMs(value: unknown, name: string, allowZero = false): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || (!allowZero && value === 0)) {
      throw new Error(`${name} must be a positive duration (e.g. "24h" or milliseconds).`);
    }
    return Math.round(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d+$/.test(trimmed)) {
      const ms = Number(trimmed);
      if (ms > 0 || (allowZero && ms === 0)) return ms;
    }
    const match = /^(\d+(?:\.\d+)?)(ms|s|m|h|d|w)$/.exec(trimmed);
    if (match) {
      const ms = Math.round(Number(match[1]) * DURATION_UNITS_MS[match[2]]);
      if (ms > 0 || (allowZero && ms === 0)) return ms;
    }
  }
  throw new Error(`${name} must be a positive duration (e.g. "24h", "60s", or milliseconds).`);
}

/**
 * Resolves the Redis connection URL from `REDIS_URL` or falls back to
 * composing one from `REDIS_HOST` (+ optional `REDIS_PORT`, `REDIS_USERNAME`, `REDIS_PASSWORD`).
 */
export function resolveRedisUrl(env: Record<string, unknown>): string | undefined {
  const direct = typeof env.REDIS_URL === 'string' ? env.REDIS_URL.trim() : '';
  if (direct) return direct;

  const host = typeof env.REDIS_HOST === 'string' ? env.REDIS_HOST.trim() : '';
  if (!host) return undefined;

  const port = typeof env.REDIS_PORT === 'string' && env.REDIS_PORT.trim() ? env.REDIS_PORT.trim() : '6379';
  const username = typeof env.REDIS_USERNAME === 'string' && env.REDIS_USERNAME.trim() ? env.REDIS_USERNAME.trim() : 'default';
  const password = typeof env.REDIS_PASSWORD === 'string' ? env.REDIS_PASSWORD : '';
  const auth = password
    ? `${encodeURIComponent(username)}:${encodeURIComponent(password)}@`
    : username !== 'default'
      ? `${encodeURIComponent(username)}@`
      : '';
  return `redis://${auth}${host}:${port}`;
}

export function validateEnv(config: Record<string, unknown>): Record<string, unknown> {
  const isProd = config.NODE_ENV === 'production';
  const redisUrl = resolveRedisUrl(config);
  if (redisUrl && !/^rediss?:\/\//i.test(redisUrl)) {
    throw new Error('REDIS_URL must start with redis:// or rediss://');
  }

  if (isProd && !redisUrl) {
    throw new Error('REDIS_URL is required when NODE_ENV=production.');
  }

  const rawTtl = config.RBAC_CACHE_TTL;
  let rbacCacheTtl = DEFAULT_RBAC_CACHE_TTL;
  const ttlProvided =
    (typeof rawTtl === 'number' && !Number.isNaN(rawTtl)) ||
    (typeof rawTtl === 'string' && rawTtl.trim() !== '');
  if (ttlProvided) {
    const parsed = Number(rawTtl);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new Error('RBAC_CACHE_TTL must be a positive integer (seconds).');
    }
    rbacCacheTtl = parsed;
  }

  const refreshTokenTtl =
    typeof config.AUTH_REFRESH_TOKEN_TTL === 'string' && config.AUTH_REFRESH_TOKEN_TTL.trim()
      ? config.AUTH_REFRESH_TOKEN_TTL.trim()
      : typeof config.AUTH_REFRESH_TOKEN_TTL === 'number'
        ? config.AUTH_REFRESH_TOKEN_TTL
        : DEFAULT_REFRESH_TOKEN_TTL;
  const refreshTokenTtlMs = parseDurationMs(refreshTokenTtl, 'AUTH_REFRESH_TOKEN_TTL');

  const refreshTokenAbsoluteTtl =
    typeof config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL === 'string' && config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL.trim()
      ? config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL.trim()
      : typeof config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL === 'number'
        ? config.AUTH_REFRESH_TOKEN_ABSOLUTE_TTL
        : DEFAULT_REFRESH_TOKEN_ABSOLUTE_TTL;
  const refreshTokenAbsoluteTtlMs = parseDurationMs(
    refreshTokenAbsoluteTtl,
    'AUTH_REFRESH_TOKEN_ABSOLUTE_TTL',
  );

  if (refreshTokenTtlMs > refreshTokenAbsoluteTtlMs) {
    throw new Error('AUTH_REFRESH_TOKEN_TTL must not exceed AUTH_REFRESH_TOKEN_ABSOLUTE_TTL.');
  }

  // Mail & Email Verification configuration
  const mailHost = typeof config.MAIL_HOST === 'string' ? config.MAIL_HOST.trim() : '';
  const mailUser = typeof config.MAIL_USER === 'string' ? config.MAIL_USER.trim() : '';
  const mailPassword = typeof config.MAIL_PASSWORD === 'string' ? config.MAIL_PASSWORD : '';
  const mailFrom =
    typeof config.MAIL_FROM === 'string' && config.MAIL_FROM.trim()
      ? config.MAIL_FROM.trim()
      : DEFAULT_MAIL_FROM;

  let mailPort = DEFAULT_MAIL_PORT;
  const rawMailPort = config.MAIL_PORT;
  const mailPortProvided =
    (typeof rawMailPort === 'number' && !Number.isNaN(rawMailPort)) ||
    (typeof rawMailPort === 'string' && rawMailPort.trim() !== '');
  if (mailPortProvided) {
    const parsedPort = Number(rawMailPort);
    if (!Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      throw new Error('MAIL_PORT must be a valid TCP port (1-65535).');
    }
    mailPort = parsedPort;
  }

  const rawWebPublicUrl =
    typeof config.WEB_PUBLIC_URL === 'string' && config.WEB_PUBLIC_URL.trim()
      ? config.WEB_PUBLIC_URL.trim()
      : '';
  if (isProd) {
    if (!mailHost) throw new Error('MAIL_HOST is required when NODE_ENV=production.');
    if (!mailUser) throw new Error('MAIL_USER is required when NODE_ENV=production.');
    if (!mailPassword) throw new Error('MAIL_PASSWORD is required when NODE_ENV=production.');
    if (!(typeof config.MAIL_FROM === 'string' && config.MAIL_FROM.trim())) {
      throw new Error('MAIL_FROM is required when NODE_ENV=production.');
    }
    if (!rawWebPublicUrl) {
      throw new Error('WEB_PUBLIC_URL is required when NODE_ENV=production.');
    }
  }

  const webPublicUrl = (rawWebPublicUrl || DEFAULT_WEB_PUBLIC_URL).replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(webPublicUrl)) {
    throw new Error('WEB_PUBLIC_URL must be a valid http:// or https:// URL.');
  }

  const rawPath =
    typeof config.EMAIL_VERIFICATION_PATH === 'string' && config.EMAIL_VERIFICATION_PATH.trim()
      ? config.EMAIL_VERIFICATION_PATH.trim()
      : DEFAULT_EMAIL_VERIFICATION_PATH;
  const emailVerificationPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;

  const emailVerificationTtl =
    typeof config.EMAIL_VERIFICATION_TTL === 'string' && config.EMAIL_VERIFICATION_TTL.trim()
      ? config.EMAIL_VERIFICATION_TTL.trim()
      : typeof config.EMAIL_VERIFICATION_TTL === 'number'
        ? config.EMAIL_VERIFICATION_TTL
        : DEFAULT_EMAIL_VERIFICATION_TTL;
  parseDurationMs(emailVerificationTtl, 'EMAIL_VERIFICATION_TTL');

  const emailResendCooldown =
    typeof config.EMAIL_RESEND_COOLDOWN === 'string' && config.EMAIL_RESEND_COOLDOWN.trim()
      ? config.EMAIL_RESEND_COOLDOWN.trim()
      : typeof config.EMAIL_RESEND_COOLDOWN === 'number'
        ? config.EMAIL_RESEND_COOLDOWN
        : DEFAULT_EMAIL_RESEND_COOLDOWN;
  parseDurationMs(emailResendCooldown, 'EMAIL_RESEND_COOLDOWN', true);

  const rawResetPath =
    typeof config.PASSWORD_RESET_PATH === 'string' && config.PASSWORD_RESET_PATH.trim()
      ? config.PASSWORD_RESET_PATH.trim()
      : DEFAULT_PASSWORD_RESET_PATH;
  const passwordResetPath = rawResetPath.startsWith('/') ? rawResetPath : `/${rawResetPath}`;

  const passwordResetTtl =
    typeof config.PASSWORD_RESET_TTL === 'string' && config.PASSWORD_RESET_TTL.trim()
      ? config.PASSWORD_RESET_TTL.trim()
      : typeof config.PASSWORD_RESET_TTL === 'number'
        ? config.PASSWORD_RESET_TTL
        : DEFAULT_PASSWORD_RESET_TTL;
  parseDurationMs(passwordResetTtl, 'PASSWORD_RESET_TTL');

  const passwordResetCooldown =
    typeof config.PASSWORD_RESET_COOLDOWN === 'string' && config.PASSWORD_RESET_COOLDOWN.trim()
      ? config.PASSWORD_RESET_COOLDOWN.trim()
      : typeof config.PASSWORD_RESET_COOLDOWN === 'number'
        ? config.PASSWORD_RESET_COOLDOWN
        : DEFAULT_PASSWORD_RESET_COOLDOWN;
  parseDurationMs(passwordResetCooldown, 'PASSWORD_RESET_COOLDOWN', true);

  const backofficeIdleTtl =
    typeof config.AUTH_BACKOFFICE_IDLE_TTL === 'string' && config.AUTH_BACKOFFICE_IDLE_TTL.trim()
      ? config.AUTH_BACKOFFICE_IDLE_TTL.trim()
      : typeof config.AUTH_BACKOFFICE_IDLE_TTL === 'number'
        ? config.AUTH_BACKOFFICE_IDLE_TTL
        : DEFAULT_BACKOFFICE_IDLE_TTL;
  parseDurationMs(backofficeIdleTtl, 'AUTH_BACKOFFICE_IDLE_TTL');

  const backofficeAccessTokenTtl =
    typeof config.AUTH_BACKOFFICE_ACCESS_TOKEN_TTL === 'string' &&
    config.AUTH_BACKOFFICE_ACCESS_TOKEN_TTL.trim()
      ? config.AUTH_BACKOFFICE_ACCESS_TOKEN_TTL.trim()
      : typeof config.AUTH_BACKOFFICE_ACCESS_TOKEN_TTL === 'number'
        ? config.AUTH_BACKOFFICE_ACCESS_TOKEN_TTL
        : DEFAULT_BACKOFFICE_ACCESS_TOKEN_TTL;
  parseDurationMs(backofficeAccessTokenTtl, 'AUTH_BACKOFFICE_ACCESS_TOKEN_TTL');

  const storage = validateStorage(config, isProduction(config));
  const notifications = validateNotifications(config, isProduction(config));
  const security = validateSecurity(config);

  return {
    ...config,
    ...storage,
    ...notifications,
    ...security,
    RBAC_CACHE_TTL: rbacCacheTtl,
    AUTH_REFRESH_TOKEN_TTL: refreshTokenTtl,
    AUTH_REFRESH_TOKEN_ABSOLUTE_TTL: refreshTokenAbsoluteTtl,
    AUTH_BACKOFFICE_IDLE_TTL: backofficeIdleTtl,
    AUTH_BACKOFFICE_ACCESS_TOKEN_TTL: backofficeAccessTokenTtl,
    MAIL_HOST: mailHost,
    MAIL_PORT: mailPort,
    MAIL_USER: mailUser,
    MAIL_PASSWORD: mailPassword,
    MAIL_FROM: mailFrom,
    WEB_PUBLIC_URL: webPublicUrl,
    EMAIL_VERIFICATION_PATH: emailVerificationPath,
    EMAIL_VERIFICATION_TTL: emailVerificationTtl,
    EMAIL_RESEND_COOLDOWN: emailResendCooldown,
    PASSWORD_RESET_PATH: passwordResetPath,
    PASSWORD_RESET_TTL: passwordResetTtl,
    PASSWORD_RESET_COOLDOWN: passwordResetCooldown,
    SYNC_MAX_BATCH: positiveInteger(config, 'SYNC_MAX_BATCH', DEFAULT_SYNC_MAX_BATCH),
    RECEIPT_EXTRACTION_TIMEOUT_MS: positiveInteger(
      config,
      'RECEIPT_EXTRACTION_TIMEOUT_MS',
      DEFAULT_RECEIPT_EXTRACTION_TIMEOUT_MS,
    ),
    ...(redisUrl ? { REDIS_URL: redisUrl } : {}),
  };
}

function isProduction(config: Record<string, unknown>): boolean {
  return config.NODE_ENV === 'production';
}

const STORAGE_KEYS = ['STORAGE_ENDPOINT', 'STORAGE_ACCESS_KEY', 'STORAGE_SECRET_KEY'] as const;

/**
 * File storage (SE-04): an S3-compatible bucket, Cloudflare R2 or MinIO. Required in production;
 * once STORAGE_BUCKET is set, the endpoint and both keys are required everywhere.
 */
export function validateStorage(
  config: Record<string, unknown>,
  production: boolean,
): Record<string, unknown> {
  const text = (name: string) => (typeof config[name] === 'string' ? (config[name] as string).trim() : '');
  const bucket = text('STORAGE_BUCKET');
  if (!bucket && production) throw new Error('STORAGE_BUCKET is required when NODE_ENV=production.');
  if (bucket) {
    for (const key of STORAGE_KEYS)
      if (!text(key)) throw new Error(`${key} is required when STORAGE_BUCKET is set.`);
    for (const key of ['STORAGE_ENDPOINT', 'STORAGE_PUBLIC_ENDPOINT']) {
      const value = text(key);
      if (value && !/^https?:\/\/[^\s/]+/.test(value)) throw new Error(`${key} must be an http:// or https:// URL.`);
    }
  }

  return {
    ...(bucket ? { STORAGE_BUCKET: bucket } : {}),
    SOURCE_MAX_BYTES: positiveInteger(config, 'SOURCE_MAX_BYTES', DEFAULT_SOURCE_MAX_BYTES),
    IMPORT_MAX_BYTES: positiveInteger(config, 'IMPORT_MAX_BYTES', DEFAULT_IMPORT_MAX_BYTES),
    IMPORT_TRANSACTION_TIMEOUT_MS: positiveInteger(
      config,
      'IMPORT_TRANSACTION_TIMEOUT_MS',
      DEFAULT_IMPORT_TRANSACTION_TIMEOUT_MS,
    ),
  };
}

function positiveInteger(config: Record<string, unknown>, name: string, fallback: number): number {
  const raw = config[name];
  const value =
    raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim()) ? fallback : Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer.`);
  return value;
}

function nonNegativeInteger(config: Record<string, unknown>, name: string, fallback: number): number {
  const raw = config[name];
  const value =
    raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim()) ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} must be a non-negative integer.`);
  return value;
}

/**
 * Push notifications (PL-18): Firebase Cloud Messaging credentials.
 * In development without credentials, LogPushGateway is used; in production, credentials are required.
 */
export function validateNotifications(
  config: Record<string, unknown>,
  production: boolean,
): Record<string, unknown> {
  const json =
    typeof config.FIREBASE_SERVICE_ACCOUNT_JSON === 'string'
      ? config.FIREBASE_SERVICE_ACCOUNT_JSON.trim()
      : '';
  const path =
    typeof config.FIREBASE_SERVICE_ACCOUNT_PATH === 'string'
      ? config.FIREBASE_SERVICE_ACCOUNT_PATH.trim()
      : '';
  if (production && !json && !path) {
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_SERVICE_ACCOUNT_PATH) is required when NODE_ENV=production.',
    );
  }
  // Fails at boot with a message that never repeats the credential (it holds the private key).
  if (json) parseFirebaseServiceAccount(json, 'FIREBASE_SERVICE_ACCOUNT_JSON');
  return {
    ...(json ? { FIREBASE_SERVICE_ACCOUNT_JSON: json } : {}),
    ...(path ? { FIREBASE_SERVICE_ACCOUNT_PATH: path } : {}),
    NOTIFICATIONS_SEND_RETRIES: nonNegativeInteger(
      config,
      'NOTIFICATIONS_SEND_RETRIES',
      DEFAULT_NOTIFICATIONS_SEND_RETRIES,
    ),
  };
}

/** The fields of a Firebase service account that `cert()` needs (PL-18 RT-02). */
export interface FirebaseServiceAccount {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/**
 * Parses a Firebase service account given as plain JSON or base64-encoded JSON. Error messages name
 * the variable only: the content holds the private key and must never reach the logs.
 */
export function parseFirebaseServiceAccount(value: string, name: string): FirebaseServiceAccount {
  const trimmed = value.trim();
  let text = trimmed;
  if (!trimmed.startsWith('{')) {
    if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(trimmed.replace(/\s+/g, ''))) {
      throw new Error(`${name} must be the service account JSON, plain or base64-encoded.`);
    }
    text = Buffer.from(trimmed, 'base64').toString('utf8');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${name} must be the service account JSON, plain or base64-encoded.`);
  }
  const field = (key: string): string => {
    const v = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>)[key] : undefined;
    return typeof v === 'string' ? v.trim() : '';
  };
  const account = {
    projectId: field('project_id'),
    clientEmail: field('client_email'),
    privateKey: field('private_key'),
  };
  if (!account.projectId || !account.clientEmail || !account.privateKey) {
    throw new Error(`${name} must contain project_id, client_email and private_key.`);
  }
  return account;
}
