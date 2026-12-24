import { Injectable, Logger } from '@nestjs/common';
import type {
  PushGateway,
  PushMessage,
  PushSendResult,
} from './push-gateway.js';

/**
 * Development / test PushGateway (PL-18 RT-02).
 * Never contacts Firebase; records delivery metadata in logs without printing raw FCM tokens.
 */
@Injectable()
export class LogPushGateway implements PushGateway {
  private readonly logger = new Logger(LogPushGateway.name);

  async send(tokens: string[], message: PushMessage): Promise<PushSendResult> {
    this.logger.log(
      `[DEV push] title="${message.title}" tokens=${tokens.length} entity=${message.data.referenceEntity ?? '-'} ref=${message.data.referenceId ?? '-'}`,
    );
    return {
      invalidTokens: [],
      retryableTokens: [],
      failedTokens: [],
      sentCount: tokens.length,
    };
  }
}
