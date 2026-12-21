import type { MailTemplateMap, MailTemplateName, RenderedMailTemplate } from '../mail.types.js';
import { renderEmailVerificationTemplate } from './email-verification.template.js';

const TEMPLATE_RENDERERS: {
  [K in MailTemplateName]: (context: MailTemplateMap[K]) => RenderedMailTemplate;
} = {
  'email-verification': renderEmailVerificationTemplate,
};

export function renderMailTemplate<T extends MailTemplateName>(
  template: T,
  context: MailTemplateMap[T],
): RenderedMailTemplate {
  return TEMPLATE_RENDERERS[template](context);
}
