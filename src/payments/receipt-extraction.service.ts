import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import { notFoundError } from '../common/errors.js';
import { validationError } from '../common/validation-error.js';
import { DEFAULT_RECEIPT_EXTRACTION_TIMEOUT_MS } from '../config/env.validation.js';
import type { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  PAYMENTS_REPOSITORY,
  type PaymentsRepository,
} from './payments.repository.js';
import {
  parseOptionalReceiptUrl,
  parseUuid,
  validateExtractionResponse,
} from './payments.rules.js';
import type {
  ExtractReceiptInput,
  ReceiptSuggestion,
} from './payments.types.js';
import {
  RECEIPT_EXTRACTION_GATEWAY,
  type ReceiptExtractionGateway,
  type ReceiptExtractionGatewayResponse,
} from './receipt-extraction.gateway.js';

export interface ExtractReceiptCaller {
  partnerId: bigint | null;
  canExtractAny: boolean;
}

/**
 * Orchestrates AI receipt OCR/extraction (AF-04):
 * - Proposes editable fields (`amount`, `date`, `reference`) with per-field confidence.
 * - Never changes `Payment.status`, `PaymentPartial`, `Sale.balanceDueUsd`, or `Partner.currentBalanceUsd`.
 * - Degrades safely to `{ readable: false }` on gateway error, timeout, or malformed response.
 */
@Injectable()
export class ReceiptExtractionService {
  private readonly logger = new Logger(ReceiptExtractionService.name);
  private readonly timeoutMs: number;

  constructor(
    @Inject(RECEIPT_EXTRACTION_GATEWAY)
    private readonly gateway: ReceiptExtractionGateway,
    @Inject(PAYMENTS_REPOSITORY) private readonly repo: PaymentsRepository,
    config: ConfigService,
  ) {
    this.timeoutMs =
      config.get<number>('RECEIPT_EXTRACTION_TIMEOUT_MS') ??
      DEFAULT_RECEIPT_EXTRACTION_TIMEOUT_MS;
  }

  async extractReceipt(
    input: ExtractReceiptInput,
    caller: ExtractReceiptCaller,
  ): Promise<ReceiptSuggestion> {
    const paymentPublicId =
      input.paymentPublicId !== undefined &&
      input.paymentPublicId !== null &&
      input.paymentPublicId !== ''
        ? parseUuid(input.paymentPublicId, 'paymentPublicId')
        : null;

    const explicitUrl = parseOptionalReceiptUrl(input.receiptImageUrl);

    let paymentId: bigint | null = null;
    let imageUrl = explicitUrl;

    if (paymentPublicId) {
      const payment = await this.repo.findPaymentByPublicId(paymentPublicId);
      if (!payment) throw notFoundError();
      if (!caller.canExtractAny && payment.partnerId !== caller.partnerId) {
        throw new GraphQLError(t('errors.auth.forbidden'), {
          extensions: { code: 'FORBIDDEN' },
        });
      }
      paymentId = payment.id;
      imageUrl = explicitUrl ?? payment.receiptImageUrl ?? null;
    }

    if (!imageUrl) {
      throw validationError('receiptImageUrl', 'INVALID');
    }

    const raw = await this.callGatewayWithTimeout(imageUrl);
    const validated = raw ? validateExtractionResponse(raw) : null;

    if (!validated) {
      if (paymentId !== null) {
        await this.repo.saveAiExtraction(paymentId, {
          readable: false,
          extractedAt: new Date().toISOString(),
        });
      }
      return {
        readable: false,
        message: t('errors.payments.receiptUnreadable'),
        amount: null,
        date: null,
        reference: null,
        confidence: null,
      };
    }

    if (paymentId !== null) {
      await this.repo.saveAiExtraction(paymentId, {
        ...validated,
        extractedAt: new Date().toISOString(),
      } as unknown as Prisma.InputJsonValue);
    }

    return {
      readable: true,
      message: null,
      amount: validated.amount,
      date: validated.date,
      reference: validated.reference,
      confidence: validated.confidence,
    };
  }

  private async callGatewayWithTimeout(
    imageUrl: string,
  ): Promise<ReceiptExtractionGatewayResponse | null> {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error(`Receipt extraction timed out after ${this.timeoutMs}ms`));
        }, this.timeoutMs);
      });

      return await Promise.race([
        this.gateway.extract(imageUrl, controller.signal),
        timeoutPromise,
      ]);
    } catch (error) {
      this.logger.warn(
        `Receipt extraction failed (degrading to manual entry): ${error instanceof Error ? error.message : String(error)}`,
      );
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
