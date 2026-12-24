import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { notFoundError } from '../common/errors.js';
import { TransactionService } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import { DEFAULT_RECEIPT_EXTRACTION_TIMEOUT_MS } from '../config/env.validation.js';
import type { Payment, Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  PAYMENTS_REPOSITORY,
  type PaymentsRepository,
} from './payments.repository.js';
import {
  configuredReceiptHosts,
  isAllowedReceiptUrl,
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
  actor: AuditActor;
  partnerId: bigint | null;
  /** Holds payments.receipt.extract: may extract any payment's receipt (staff). */
  canExtractAny: boolean;
}

/**
 * Orchestrates AI receipt OCR/extraction (AF-04):
 * - Proposes editable fields (`amount`, `date`, `reference`) with per-field confidence.
 * - Never changes `Payment.status`, `PaymentPartial`, `Sale.balanceDueUsd`, or `Partner.currentBalanceUsd`.
 * - Degrades safely to `{ readable: false }` on gateway error, timeout, or malformed response.
 * - Only reads images on the hosts clients are given for receipts (RECEIPT_IMAGE_HOSTS and
 *   STORAGE_PUBLIC_ENDPOINT, or STORAGE_ENDPOINT when no public endpoint is set; see
 *   configuredReceiptHosts): any other host, including the API's internal storage address, is
 *   refused, so the gateway cannot be pointed at internal addresses.
 * - With a payment, only the payment's own receiptImageUrl is read, the payment must be the caller's
 *   (someone else's answers NOT_FOUND) unless the caller holds payments.receipt.extract, and the
 *   result is saved in aiExtraction, audited, only while the payment is REPORTED.
 */
@Injectable()
export class ReceiptExtractionService {
  private readonly logger = new Logger(ReceiptExtractionService.name);
  private readonly timeoutMs: number;
  private readonly allowedHosts: ReadonlySet<string>;

  constructor(
    @Inject(RECEIPT_EXTRACTION_GATEWAY)
    private readonly gateway: ReceiptExtractionGateway,
    @Inject(PAYMENTS_REPOSITORY) private readonly repo: PaymentsRepository,
    config: ConfigService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {
    this.timeoutMs =
      config.get<number>('RECEIPT_EXTRACTION_TIMEOUT_MS') ??
      DEFAULT_RECEIPT_EXTRACTION_TIMEOUT_MS;
    this.allowedHosts = configuredReceiptHosts({
      RECEIPT_IMAGE_HOSTS: config.get<string>('RECEIPT_IMAGE_HOSTS'),
      STORAGE_PUBLIC_ENDPOINT: config.get<string>('STORAGE_PUBLIC_ENDPOINT'),
      STORAGE_ENDPOINT: config.get<string>('STORAGE_ENDPOINT'),
    });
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

    let payment: Payment | null = null;
    let imageUrl = explicitUrl;

    if (paymentPublicId) {
      payment = await this.repo.findPaymentByPublicId(paymentPublicId);
      // Someone else's payment answers NOT_FOUND, like one that does not exist.
      if (
        !payment ||
        (!caller.canExtractAny && payment.partnerId !== caller.partnerId)
      ) {
        throw notFoundError();
      }
      // The receipt of a payment is the one stored with it: another URL is not read for it.
      if (explicitUrl && explicitUrl !== payment.receiptImageUrl) {
        throw validationError('receiptImageUrl', 'INVALID');
      }
      imageUrl = payment.receiptImageUrl ?? null;
    }

    if (!imageUrl) {
      throw validationError('receiptImageUrl', 'REQUIRED');
    }
    if (!isAllowedReceiptUrl(imageUrl, this.allowedHosts)) {
      throw validationError('receiptImageUrl', 'INVALID');
    }

    const raw = await this.callGatewayWithTimeout(imageUrl);
    const validated = raw ? validateExtractionResponse(raw) : null;
    const extraction = validated
      ? { ...validated, extractedAt: new Date().toISOString() }
      : { readable: false, extractedAt: new Date().toISOString() };

    if (payment) await this.save(payment, extraction, caller.actor);

    if (!validated) {
      return {
        readable: false,
        message: t('errors.payments.receiptUnreadable'),
        amount: null,
        date: null,
        reference: null,
        confidence: null,
      };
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

  /**
   * Keeps what the AI read in Payment.aiExtraction, audited, only while the payment waits for
   * verification (REPORTED): a verified or rejected payment is not rewritten. The payment is locked
   * and read again inside the transaction, so the audited old value is the one actually replaced
   * even when two extractions of the same payment run at the same time.
   */
  private async save(
    payment: Payment,
    extraction: Record<string, unknown>,
    actor: AuditActor,
  ): Promise<void> {
    if (payment.status !== 'REPORTED') return;
    await this.transactions.run(async (tx) => {
      const current = await this.repo.lockPayment(tx, payment.id);
      if (!current || current.status !== 'REPORTED') return;
      const saved = await this.repo.saveAiExtraction(
        tx,
        payment.id,
        extraction as Prisma.InputJsonValue,
      );
      if (!saved) return;
      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'Payment',
          entityPublicId: payment.publicId,
          oldValues: { aiExtraction: current.aiExtraction },
          newValues: { aiExtraction: extraction },
          reason: 'RECEIPT_EXTRACTION',
        },
        tx,
      );
    });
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
