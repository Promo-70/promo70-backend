import {
  AcceptLanguageLocaleResolver,
  HeaderLocaleResolver,
  type I18nForRootOptions,
  JsonI18nLoader,
  QueryLocaleResolver,
} from '@nestjs/i18n';
import './translations.js';

export const SUPPORTED_LOCALES = ['en', 'es'];

/**
 * English is the default. A request picks its locale with ?lang=es, the x-lang
 * header or Accept-Language, in that order.
 */
export const i18nOptions = (): I18nForRootOptions => ({
  defaultLocale: 'en',
  supportedLocales: SUPPORTED_LOCALES,
  loader: new JsonI18nLoader({ path: import.meta.dirname }),
  resolvers: [new QueryLocaleResolver('lang'), new HeaderLocaleResolver('x-lang'), new AcceptLanguageLocaleResolver()],
});
