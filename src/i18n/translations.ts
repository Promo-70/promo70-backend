import type errors from './en/errors.json';
import type search from './en/search.json';

/** Catalog shape, taken from the English files: other locales must have the same keys. */
export interface Translations {
  errors: typeof errors;
  search: typeof search;
}

declare module '@nestjs/i18n' {
  interface I18nTypes {
    translations: Translations;
  }
}
