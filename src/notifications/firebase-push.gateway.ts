import { Logger } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import {
  cert,
  getApps,
  initializeApp,
  type App as FirebaseApp,
  type ServiceAccount,
} from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { isInvalidFcmTokenError } from './notifications.rules.js';
import type {
  PushGateway,
  PushMessage,
  PushSendResult,
} from './push-gateway.js';

export interface FirebaseCredentialsConfig {
  serviceAccountJson?: string;
  serviceAccountPath?: string;
}

/**
 * Parses Firebase service account credentials from either raw JSON, base64-encoded JSON,
 * or a JSON file path (PL-18 RT-02).
 */
export function loadServiceAccount(
  cfg: FirebaseCredentialsConfig,
): ServiceAccount {
  let raw = '';
  if (cfg.serviceAccountJson?.trim()) {
    const trimmed = cfg.serviceAccountJson.trim();
    raw = trimmed.startsWith('{')
      ? trimmed
      : Buffer.from(trimmed, 'base64').toString('utf8');
  } else if (cfg.serviceAccountPath?.trim()) {
    raw = readFileSync(cfg.serviceAccountPath.trim(), 'utf8');
  } else {
    throw new Error('Missing Firebase service account credentials.');
  }
  const parsed = JSON.parse(raw) as ServiceAccount;
  return parsed;
}

/**
 * Production PushGateway backed by `firebase-admin` (PL-18 RT-01 / RT-02 / RT-05).
 * Separates permanently invalid registration tokens from transient errors so invalid devices
 * are deactivated without retrying and transient errors are retried without deactivating.
 */
export class FirebasePushGateway implements PushGateway {
  private readonly logger = new Logger(FirebasePushGateway.name);
  private readonly app: FirebaseApp;

  constructor(cfg: FirebaseCredentialsConfig) {
    const existing = getApps().find((a) => a.name === 'karsys-notifications');
    this.app =
      existing ??
      initializeApp(
        { credential: cert(loadServiceAccount(cfg)) },
        'karsys-notifications',
      );
  }

  async send(tokens: string[], message: PushMessage): Promise<PushSendResult> {
    if (tokens.length === 0) {
      return { invalidTokens: [], retryableTokens: [], sentCount: 0 };
    }
    const messaging = getMessaging(this.app);
    const response = await messaging.sendEachForMulticast({
      tokens,
      notification: {
        title: message.title,
        body: message.body,
      },
      data: message.data,
    });

    const invalidTokens: string[] = [];
    const retryableTokens: string[] = [];

    response.responses.forEach((res, index) => {
      if (res.success) return;
      const token = tokens[index];
      const code = res.error?.code ?? '';
      if (isInvalidFcmTokenError(code)) {
        invalidTokens.push(token);
      } else {
        retryableTokens.push(token);
        this.logger.warn(
          `FCM transient error (${code || 'unknown'}) for device index ${index}: ${res.error?.message ?? 'send failed'}`,
        );
      }
    });

    return {
      invalidTokens,
      retryableTokens,
      sentCount: response.successCount,
    };
  }
}
