import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import '../i18n/translations.js';

export type ValidationReason = 'REQUIRED' | 'INVALID';

/**
 * Sprint 1 validation error (contract PL-04): HTTP 200 with errors[] and
 * extensions { code: 'VAL-001', details: { field, reason } }. The message is
 * translated for the request locale; formatError adds the traceId.
 */
export function validationError(field: string, reason: ValidationReason): GraphQLError {
  const message = reason === 'REQUIRED' ? t('errors.validation.required') : t('errors.validation.invalid');
  return new GraphQLError(message, {
    extensions: { code: 'VAL-001', details: { field, reason } },
  });
}
