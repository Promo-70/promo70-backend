import type { SafeHtml } from '@nestjs/mail';

export interface EmailVerificationContext {
  fullName: string;
  verificationUrl: string;
  /** Human-readable expiration label in Spanish (e.g. "24 horas"). */
  expiresInLabel: string;
}

export interface PasswordResetContext {
  fullName: string;
  resetUrl: string;
  /** Human-readable expiration label in Spanish (e.g. "30 minutos"). */
  expiresInLabel: string;
}

export interface StaffInvitationContext {
  fullName: string;
  username: string;
  /** Link to choose the password (a password reset link with a longer life). */
  setPasswordUrl: string;
  /** Human-readable expiration label in Spanish (e.g. "3 días"). */
  expiresInLabel: string;
}

/**
 * Registry of transactional email templates.
 */
export interface MailTemplateMap {
  'email-verification': EmailVerificationContext;
  'password-reset': PasswordResetContext;
  'staff-invitation': StaffInvitationContext;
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
