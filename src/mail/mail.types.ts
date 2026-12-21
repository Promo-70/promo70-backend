import type { SafeHtml } from '@nestjs/mail';

export interface EmailVerificationContext {
  fullName: string;
  verificationUrl: string;
  /** Human-readable expiration label in Spanish (e.g. "24 horas"). */
  expiresInLabel: string;
}

/**
 * Registry of transactional email templates.
 * PL-15 (password reset) extends this map with its template context.
 */
export interface MailTemplateMap {
  'email-verification': EmailVerificationContext;
}

export type MailTemplateName = keyof MailTemplateMap;

export interface SendMailInput<T extends MailTemplateName = MailTemplateName> {
  to: string;
  template: T;
  context: MailTemplateMap[T];
}

export interface RenderedMailTemplate {
  subject: string;
  html: SafeHtml;
  text: string;
}
