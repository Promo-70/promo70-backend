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
import { parseFirebaseServiceAccount } from '../config/env.validation.js';
import { classifyFcmError } from './notifications.rules.js';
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
 * or a JSON file path (PL-18 RT-02). Errors never include the file or variable content.
 */
export function loadServiceAccount(
  cfg: FirebaseCredentialsConfig,
): ServiceAccount {
  if (cfg.serviceAccountJson?.trim()) {
    return parseFirebaseServiceAccount(
      cfg.serviceAccountJson,
      'FIREBASE_SERVICE_ACCOUNT_JSON',
    );
  }
  if (cfg.serviceAccountPath?.trim()) {
    let raw: string;
    try {
      raw = readFileSync(cfg.serviceAccountPath.trim(), 'utf8');
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_PATH cannot be read.');
    }
    return parseFirebaseServiceAccount(raw, 'FIREBASE_SERVICE_ACCOUNT_PATH');
  }
  throw new Error('Missing Firebase service account credentials.');
}

const FCM_ERROR_TYPE = 'type.googleapis.com/google.firebase.fcm.v1.FcmError';
/** Tokens remembered so a sender mismatch is logged as an error once, not on every notice. */
const MAX_REMEMBERED_MISMATCHES = 1_000;

/**
 * Raw FCM v1 `errorCode` (e.g. `SENDER_ID_MISMATCH`) from the error's HTTP response. firebase-admin
 * folds several of them into one `messaging/*` code; the raw one is only in `httpResponse.data`.
 */
export function fcmErrorCodeOf(error: unknown): string | null {
  const data = (error as { httpResponse?: { data?: unknown } } | null)
    ?.httpResponse?.data as
    { error?: { details?: Array<Record<string, unknown>> } } | undefined;
  const details = data?.error?.details;
  if (!Array.isArray(details)) return null;
  const fcm = details.find((d) => d?.['@type'] === FCM_ERROR_TYPE);
  return typeof fcm?.errorCode === 'string' ? fcm.errorCode : null;
}

/**
 * Production PushGateway backed by `firebase-admin` (PL-18 RT-01 / RT-02 / RT-05).
 * Separates permanently invalid registration tokens from transient errors so invalid devices
 * are deactivated without retrying and transient errors are retried without deactivating.
 */
export class FirebasePushGateway implements PushGateway {
  private readonly logger = new Logger(FirebasePushGateway.name);
  private readonly app: FirebaseApp;
  /** True once FCM accepted any message: the credentials work for this Firebase project. */
  private credentialsProven = false;
  private readonly loggedMismatches = new Set<string>();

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
      return {
        invalidTokens: [],
        retryableTokens: [],
        failedTokens: [],
        sentCount: 0,
      };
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

    if (response.successCount > 0) this.credentialsProven = true;

    const invalidTokens: string[] = [];
    const retryableTokens: string[] = [];
    const failedTokens: string[] = [];

    response.responses.forEach((res, index) => {
      if (res.success) return;
      const token = tokens[index];
      const code = res.error?.code ?? '';
      const detail = `FCM error (${code || 'unknown'}) for device index ${index}: ${res.error?.message ?? 'send failed'}`;
      switch (
        classifyFcmError(code, res.error?.message, fcmErrorCodeOf(res.error))
      ) {
        case 'INVALID_TOKEN':
          invalidTokens.push(token);
          break;
        case 'SENDER_MISMATCH':
          // The token belongs to another Firebase project. Once these credentials are known to work,
          // that is the token's fault: deactivate it. Before that it may be a wrong service account
          // (every token mismatches), so keep the device and log the error once per token.
          if (this.credentialsProven) {
            invalidTokens.push(token);
            this.logger.warn(
              `${detail}. Token from another Firebase project; device deactivated.`,
            );
          } else {
            failedTokens.push(token);
            this.logMismatchOnce(token, detail);
          }
          break;
        case 'CREDENTIALS':
          failedTokens.push(token);
          this.logger.error(
            `${detail}. Check the Firebase/APNs credentials; not retried.`,
          );
          break;
        case 'PERMANENT':
          failedTokens.push(token);
          this.logger.error(`${detail}. Message rejected; not retried.`);
          break;
        default:
          retryableTokens.push(token);
          this.logger.warn(`${detail}. Will retry.`);
      }
    });

    return {
      invalidTokens,
      retryableTokens,
      failedTokens,
      sentCount: response.successCount,
    };
  }

  private logMismatchOnce(token: string, detail: string): void {
    if (this.loggedMismatches.has(token)) {
      this.logger.debug(`${detail}. Sender mismatch already reported.`);
      return;
    }
    if (this.loggedMismatches.size >= MAX_REMEMBERED_MISMATCHES) {
      this.loggedMismatches.clear();
    }
    this.loggedMismatches.add(token);
    this.logger.error(
      `${detail}. Sender ID mismatch: the token was issued for another Firebase project, or the service account is wrong. Not retried.`,
    );
  }
}
