import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import https from 'node:https';
import tls from 'node:tls';
import { SECTIGO_OV_R36 } from './bcv-ca.js';
import { parseBcvUsdRate, type PublishedRate } from './rate.rules.js';

export const RATE_SOURCE = Symbol('RATE_SOURCE');

/** Where the official rate comes from. Tests replace it with a fake. */
export interface RateSource {
  fetchUsdRate(): Promise<PublishedRate>;
}

const DEFAULT_URL = 'https://www.bcv.org.ve/';
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 3 * 1024 * 1024;

/**
 * Downloads the BCV home page and reads the USD block (`id="dolar"`).
 * TLS stays verified: the server omits its intermediate certificate, so it is added to Node's roots
 * (see bcv-ca.ts) instead of turning verification off.
 */
@Injectable()
export class BcvRateSource implements RateSource {
  private readonly url: string;
  private readonly ca = [...tls.rootCertificates, SECTIGO_OV_R36];

  constructor(@Optional() config?: ConfigService) {
    this.url = config?.get<string>('BCV_URL')?.trim() || DEFAULT_URL;
  }

  async fetchUsdRate(): Promise<PublishedRate> {
    return parseBcvUsdRate(await this.download());
  }

  private download(): Promise<string> {
    return new Promise((resolve, reject) => {
      const req = https.get(
        this.url,
        {
          ca: this.ca,
          timeout: TIMEOUT_MS,
          headers: { accept: 'text/html', 'user-agent': 'karsys-rate-sync' },
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            reject(new Error(`BCV answered HTTP ${res.statusCode}`));
            return;
          }
          let size = 0;
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > MAX_BYTES)
              req.destroy(new Error('BCV page is larger than expected'));
            else chunks.push(chunk);
          });
          res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          res.on('error', reject);
        },
      );
      req.on('timeout', () =>
        req.destroy(new Error(`BCV did not answer in ${TIMEOUT_MS / 1000} s`)),
      );
      req.on('error', reject);
    });
  }
}
