import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  changeReason,
  PARAMETER_KEYS,
  PARAMETERS,
  type ParameterKey,
  parameterKey,
  parameterValue,
} from './system-parameters.rules.js';

const fails = (
  key: ParameterKey,
  raw: string | undefined,
  reason: 'REQUIRED' | 'INVALID',
) =>
  expectValidationError(
    Promise.resolve().then(() => parameterValue(key, raw)),
    'value',
    reason,
  );

describe('parameter catalog', () => {
  it.each(PARAMETER_KEYS)(
    '%s: its seed value is valid and empty is REQUIRED',
    async (key) => {
      expect(() => parameterValue(key, PARAMETERS[key].initial)).not.toThrow();
      await fails(key, '   ', 'REQUIRED');
      await fails(key, undefined, 'REQUIRED');
    },
  );

  it.each([
    'QUOTE_VALIDITY_DAYS',
    'RESERVATION_TTL_MINUTES',
    'OFFLINE_MAX_TTL_HOURS',
  ] as const)('%s: a positive integer within its maximum', async (key) => {
    expect(parameterValue(key, ' 7 ')).toEqual({ stored: '7', value: 7 });
    for (const bad of ['0', '-1', '1.5', 'abc', '99999999'])
      await fails(key, bad, 'INVALID');
  });

  it('maximums: 365 days, a week of minutes, 720 hours', async () => {
    expect(parameterValue('QUOTE_VALIDITY_DAYS', '365').value).toBe(365);
    await fails('QUOTE_VALIDITY_DAYS', '366', 'INVALID');
    expect(parameterValue('RESERVATION_TTL_MINUTES', '10080').value).toBe(
      10080,
    );
    await fails('OFFLINE_MAX_TTL_HOURS', '721', 'INVALID');
  });

  it.each(['CASH_DIFF_TOLERANCE_USD', 'CASH_DIFF_TOLERANCE_VES'] as const)(
    '%s: an amount >= 0 with up to 2 decimals',
    async (key) => {
      const { stored, value } = parameterValue(key, '2.5');
      expect(stored).toBe('2.50');
      expect(value.toFixed(2)).toBe('2.50');
      expect(parameterValue(key, '0').stored).toBe('0.00');
      for (const bad of ['-1', '1.234', '1,5', 'x'])
        await fails(key, bad, 'INVALID');
    },
  );

  it('COSTING_METHOD: AVERAGE or FIFO, case-insensitive', async () => {
    expect(parameterValue('COSTING_METHOD', ' fifo ')).toEqual({
      stored: 'FIFO',
      value: 'FIFO',
    });
    expect(parameterValue('COSTING_METHOD', 'AVERAGE').stored).toBe('AVERAGE');
    for (const bad of ['LIFO', 'PROMEDIO', '1']) {
      await fails('COSTING_METHOD', bad, 'INVALID');
    }
  });

  it('BUSINESS_CONTACT_INFO: an object with phone, email and address', async () => {
    const ok = parameterValue(
      'BUSINESS_CONTACT_INFO',
      '{"phone":" 0212-5550000 ","email":"ventas@promo70.com","address":"Caracas"}',
    );
    expect(ok.value).toEqual({
      phone: '0212-5550000',
      email: 'ventas@promo70.com',
      address: 'Caracas',
    });
    expect(JSON.parse(ok.stored)).toEqual(ok.value);
    for (const bad of [
      '{"phone":"1","email":"ventas@promo70.com"}',
      '{"phone":"1","email":"no-es-correo","address":"x"}',
      '{"phone":"","email":"a@b.co","address":"x"}',
      '[1,2]',
      'no json',
    ]) {
      await fails('BUSINESS_CONTACT_INFO', bad, 'INVALID');
    }
  });

  it('unknown keys are INVALID (no keys are created from the API); the key is case-insensitive', async () => {
    expect(parameterKey(' quote_validity_days ')).toBe('QUOTE_VALIDITY_DAYS');
    await expectValidationError(
      Promise.resolve().then(() => parameterKey('NEW_KEY')),
      'key',
      'INVALID',
    );
    await expectValidationError(
      Promise.resolve().then(() => parameterKey('')),
      'key',
      'REQUIRED',
    );
  });

  it('the reason is required', async () => {
    expect(changeReason(' política nueva ')).toBe('política nueva');
    await expectValidationError(
      Promise.resolve().then(() => changeReason(' ')),
      'reason',
      'REQUIRED',
    );
  });
});
