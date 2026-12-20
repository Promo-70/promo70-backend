import { decimal } from '../common/input.js';
import { validationError } from '../common/validation-error.js';
import { Prisma } from '../generated/prisma/client.js';

/** USD to VES rate as published by the BCV: value with 6 decimals and the date it applies from. */
export interface PublishedRate {
  value: string;
  effectiveDate: Date;
}

/** The BCV page changed or did not carry the rate: nothing is saved. */
export class BcvFormatError extends Error {
  override readonly name = 'BcvFormatError';
}

/** rate_value is decimal(18,6) and must be greater than zero. */
export function rateValue(raw: string | null | undefined): string {
  if (raw == null || String(raw).trim() === '')
    throw validationError('rateValue', 'REQUIRED');
  return decimal('rateValue', String(raw), {
    scale: 6,
    precision: 18,
    greaterThan: 0,
  });
}

/**
 * Reads the USD rate from the BCV home page (https://www.bcv.org.ve/).
 *
 * - The value is the `<strong>` inside the block with `id="dolar"`, written the Venezuelan way:
 *   `947,40280000` or `1.011,44722928` (dot for thousands, comma for decimals). It is rounded to the
 *   6 decimals that rate_value keeps.
 * - The date is the "Fecha Valor" after that block (`<span property="dc:date" content="2026-12-21T00:00:00-04:00">`).
 *   The BCV publishes in the afternoon the rate for the next business day, so this date is usually in
 *   the future: the rate is saved now and applies from that moment (RF-02).
 */
export function parseBcvUsdRate(html: string): PublishedRate {
  const start = html.search(/\bid\s*=\s*["']dolar["']/i);
  if (start < 0)
    throw new BcvFormatError('BCV page has no element with id="dolar"');
  const after = html.slice(start);

  const strong = /<strong\b[^>]*>\s*([\d.,]+)\s*<\/strong>/i.exec(
    after.slice(0, 3000),
  );
  if (!strong)
    throw new BcvFormatError('BCV #dolar block has no <strong> value');
  const value = venezuelanNumber(strong[1]);

  const dateTag = /<[^>]*\bproperty\s*=\s*["']dc:date["'][^>]*>/i.exec(
    after.slice(0, 6000),
  );
  const content =
    dateTag && /\bcontent\s*=\s*["']([^"']+)["']/i.exec(dateTag[0]);
  if (!content)
    throw new BcvFormatError(
      'BCV page has no "Fecha Valor" after the USD rate',
    );
  const effectiveDate = new Date(content[1]);
  if (Number.isNaN(effectiveDate.getTime()))
    throw new BcvFormatError(`BCV "Fecha Valor" is not a date: ${content[1]}`);

  return { value, effectiveDate };
}

/** `1.011,44722928` -> `1011.447229`; rejects anything that is not a positive number. */
export function venezuelanNumber(text: string): string {
  const trimmed = text.trim();
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(trimmed))
    throw new BcvFormatError(`BCV rate is not a number: ${trimmed}`);
  const value = new Prisma.Decimal(
    trimmed.replace(/\./g, '').replace(',', '.'),
  ).toDecimalPlaces(6, Prisma.Decimal.ROUND_HALF_UP);
  if (value.lte(0))
    throw new BcvFormatError(`BCV rate is not positive: ${trimmed}`);
  return value.toFixed(6);
}
