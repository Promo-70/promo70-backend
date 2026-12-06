import type { I18nContext } from '@nestjs/i18n';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import { validationError } from './validation-error.js';

describe('validationError', () => {
  let i18n: I18nContext;

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  it('builds VAL-001 with the field and reason', () => {
    const error = i18n.run('en', () => validationError('brandId', 'REQUIRED'));
    expect(error.extensions).toEqual({ code: 'VAL-001', details: { field: 'brandId', reason: 'REQUIRED' } });
  });

  it.each([
    ['en', 'REQUIRED', 'This field is required.'],
    ['en', 'INVALID', 'The value is not valid.'],
    ['es', 'REQUIRED', 'Este campo es obligatorio.'],
    ['es', 'INVALID', 'El valor indicado no es válido.'],
  ] as const)('translates the %s message for %s', (locale, reason, message) => {
    expect(i18n.run(locale, () => validationError('year', reason)).message).toBe(message);
  });

  it('falls back to English for an unsupported locale', () => {
    expect(i18n.run('fr', () => validationError('year', 'REQUIRED')).message).toBe('This field is required.');
  });
});
