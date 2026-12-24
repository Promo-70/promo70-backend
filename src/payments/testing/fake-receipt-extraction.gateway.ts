import type {
  ReceiptExtractionGateway,
  ReceiptExtractionGatewayResponse,
} from '../receipt-extraction.gateway.js';

/** Configurable fake gateway for AF-04 unit and e2e tests. */
export class FakeReceiptExtractionGateway implements ReceiptExtractionGateway {
  nextResponse: ReceiptExtractionGatewayResponse = {
    readable: true,
    amount: '25.50',
    date: '2026-12-23T14:00:00.000Z',
    reference: 'ZEL-889900',
    confidence: { amount: 0.96, date: 0.91, reference: 0.94 },
  };
  nextError: Error | null = null;
  delayMs = 0;
  readonly calls: string[] = [];

  async extract(
    imageUrl: string,
    signal?: AbortSignal,
  ): Promise<ReceiptExtractionGatewayResponse> {
    this.calls.push(imageUrl);
    if (this.delayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, this.delayMs);
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            reject(new Error('Aborted'));
          },
          { once: true },
        );
      });
    }
    if (this.nextError) throw this.nextError;
    return this.nextResponse;
  }
}
