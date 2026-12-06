import { I18nContext, I18nModule } from '@nestjs/i18n';
import { Test } from '@nestjs/testing';
import { i18nOptions } from '../i18n.options.js';

/**
 * Loads the real catalogs so unit tests can run code in a locale:
 * `i18n.run('es', () => service.searchByCode('X'))`.
 * Outside a locale context, t() returns the key.
 */
export async function createI18nContext(): Promise<I18nContext> {
  const moduleRef = await Test.createTestingModule({ imports: [I18nModule.forRoot(i18nOptions())] }).compile();
  await moduleRef.init();
  return moduleRef.get(I18nContext);
}
