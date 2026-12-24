import { Injectable } from '@nestjs/common';

export const RECEIPT_EXTRACTION_GATEWAY = Symbol('RECEIPT_EXTRACTION_GATEWAY');

export interface ReceiptExtractionConfidence {
  amount?: number | null;
  date?: number | null;
  reference?: number | null;
}

export interface ReceiptExtractionGatewayResponse {
  readable: boolean;
  amount?: string | null;
  date?: string | null;
  reference?: string | null;
  confidence?: ReceiptExtractionConfidence | null;
}

/**
 * Port to the AI team's receipt OCR/extraction service (AF-04 RT-01).
 * The AI proposes editable values; it NEVER approves payments or alters balances (RN-03 / RN-07).
 */
export interface ReceiptExtractionGateway {
  extract(
    imageUrl: string,
    signal?: AbortSignal,
  ): Promise<ReceiptExtractionGatewayResponse>;
}

/** Default provider until the AI team delivers the real adapter: degrades safely to manual entry. */
@Injectable()
export class NullReceiptExtractionGateway implements ReceiptExtractionGateway {
  extract(): Promise<ReceiptExtractionGatewayResponse> {
    return Promise.resolve({ readable: false });
  }
}
