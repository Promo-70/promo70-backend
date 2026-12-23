import type { MailTemplateMap, MailTemplateName, RenderedMailTemplate } from '../mail.types.js';
import { renderEmailVerificationTemplate } from './email-verification.template.js';
import { renderPasswordResetTemplate } from './password-reset.template.js';
import { renderStaffInvitationTemplate } from './staff-invitation.template.js';

const TEMPLATE_RENDERERS: {
  [K in MailTemplateName]: (context: MailTemplateMap[K]) => RenderedMailTemplate;
} = {
  'email-verification': renderEmailVerificationTemplate,
  'password-reset': renderPasswordResetTemplate,
  'staff-invitation': renderStaffInvitationTemplate,
};

export function renderMailTemplate<T extends MailTemplateName>(
  template: T,
  context: MailTemplateMap[T],
): RenderedMailTemplate {
  return TEMPLATE_RENDERERS[template](context);
}
