import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

const sendEachForMulticast = vi.fn();

vi.mock('firebase-admin/app', () => ({
  cert: vi.fn((account: unknown) => account),
  getApps: vi.fn(() => []),
  initializeApp: vi.fn(() => ({ name: 'karsys-notifications' })),
}));
vi.mock('firebase-admin/messaging', () => ({
  getMessaging: vi.fn(() => ({ sendEachForMulticast })),
}));

const { FirebasePushGateway, loadServiceAccount } =
  await import('./firebase-push.gateway.js');

const ACCOUNT = {
  project_id: 'karsys-test',
  client_email: 'push@karsys-test.iam.gserviceaccount.com',
  private_key: 'SECRET-KEY-MATERIAL',
};
const fail = (code: string, message = 'failed') => ({
  success: false,
  error: { code, message },
});

describe('FirebasePushGateway (PL-18 RT-05)', () => {
  it('splits FCM failures into invalid, failed (not retried) and retryable tokens', async () => {
    sendEachForMulticast.mockResolvedValueOnce({
      successCount: 1,
      responses: [
        { success: true },
        fail('messaging/registration-token-not-registered'),
        fail(
          'messaging/invalid-argument',
          'The registration token is not a valid FCM registration token',
        ),
        fail('messaging/third-party-auth-error'),
        fail('messaging/server-unavailable'),
      ],
    });
    const gateway = new FirebasePushGateway({
      serviceAccountJson: JSON.stringify(ACCOUNT),
    });
    const result = await gateway.send(
      ['ok', 'gone', 'malformed', 'apns', 'busy'],
      {
        title: 't',
        body: 'b',
        data: {},
      },
    );
    expect(result).toEqual({
      sentCount: 1,
      invalidTokens: ['gone', 'malformed'],
      failedTokens: ['apns'],
      retryableTokens: ['busy'],
    });
  });

  it('deactivates a sender-mismatched token only once the credentials have sent something', async () => {
    const mismatch = {
      success: false,
      error: {
        code: 'messaging/mismatched-credential',
        message: 'SenderId mismatch',
        httpResponse: {
          status: 403,
          data: {
            error: {
              status: 'PERMISSION_DENIED',
              details: [
                {
                  '@type':
                    'type.googleapis.com/google.firebase.fcm.v1.FcmError',
                  errorCode: 'SENDER_ID_MISMATCH',
                },
              ],
            },
          },
        },
      },
    };
    const permissionDenied = fail(
      'messaging/mismatched-credential',
      'Permission denied',
    );
    const gateway = new FirebasePushGateway({
      serviceAccountJson: JSON.stringify(ACCOUNT),
    });
    const message = { title: 't', body: 'b', data: {} };

    // Nothing accepted yet: it may be a wrong service account, so the device is kept
    sendEachForMulticast.mockResolvedValueOnce({
      successCount: 0,
      responses: [mismatch, permissionDenied],
    });
    await expect(gateway.send(['other', 'denied'], message)).resolves.toEqual({
      sentCount: 0,
      invalidTokens: [],
      failedTokens: ['other', 'denied'],
      retryableTokens: [],
    });

    // Once FCM accepts a message, a sender mismatch is the token's fault: deactivate it.
    // PERMISSION_DENIED (same messaging code, no FCM detail) stays a credentials error.
    sendEachForMulticast.mockResolvedValueOnce({
      successCount: 1,
      responses: [{ success: true }, mismatch, permissionDenied],
    });
    await expect(
      gateway.send(['ok', 'other', 'denied'], message),
    ).resolves.toEqual({
      sentCount: 1,
      invalidTokens: ['other'],
      failedTokens: ['denied'],
      retryableTokens: [],
    });
  });

  it('loads credentials from a file and never echoes their content on error', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fcm-'));
    const good = join(dir, 'good.json');
    writeFileSync(good, JSON.stringify(ACCOUNT));
    expect(loadServiceAccount({ serviceAccountPath: good })).toMatchObject({
      projectId: 'karsys-test',
    });

    const broken = join(dir, 'broken.json');
    writeFileSync(broken, '{"private_key": "SECRET-KEY-MATERIAL",');
    for (const cfg of [
      { serviceAccountPath: broken },
      { serviceAccountPath: join(dir, 'missing.json') },
      { serviceAccountJson: '{"private_key": "SECRET-KEY-MATERIAL"' },
    ]) {
      let message = '';
      try {
        loadServiceAccount(cfg);
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toMatch(/^FIREBASE_SERVICE_ACCOUNT_(JSON|PATH)/);
      expect(message).not.toContain('SECRET-KEY-MATERIAL');
    }
  });
});
