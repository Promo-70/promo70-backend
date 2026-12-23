export const PUSH_GATEWAY = Symbol('PUSH_GATEWAY');

export interface PushMessage {
  title: string;
  body: string;
  /** String-keyed data payload delivered to the mobile app to open the related record (RF-03). */
  data: Record<string, string>;
}

export interface PushSendResult {
  /** FCM tokens reported as invalid or unregistered; caller must deactivate these devices (RT-05). */
  invalidTokens: string[];
  /** FCM tokens that failed due to transient errors (network/5xx); caller may retry (RT-05). */
  retryableTokens: string[];
  /** Number of devices that accepted the message. */
  sentCount: number;
}

/**
 * Push delivery boundary (PL-18 RT-01).
 * `firebase-admin` lives solely behind `FirebasePushGateway`; local dev and tests use `LogPushGateway`.
 */
export interface PushGateway {
  send(tokens: string[], message: PushMessage): Promise<PushSendResult>;
}
