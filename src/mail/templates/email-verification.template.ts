import { html } from '@nestjs/mail';
import type { EmailVerificationContext, RenderedMailTemplate } from '../mail.types.js';

export function renderEmailVerificationTemplate(
  context: EmailVerificationContext,
): RenderedMailTemplate {
  const { fullName, verificationUrl, expiresInLabel } = context;

  return {
    subject: 'Confirma tu correo electrónico en Karsys',
    html: html`
      <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 560px; margin: 0 auto; line-height: 1.5;">
        <h2 style="color: #111827;">Confirma tu correo electrónico</h2>
        <p>Hola ${fullName},</p>
        <p>
          Gracias por registrarte en <strong>Karsys</strong>. Para activar tu cuenta y poder iniciar sesión,
          confirma tu dirección de correo haciendo clic en el siguiente botón:
        </p>
        <p style="margin: 24px 0;">
          <a
            href="${verificationUrl}"
            style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600;"
          >
            Confirmar correo
          </a>
        </p>
        <p>Si el botón no funciona, copia y pega este enlace en tu navegador:</p>
        <p style="word-break: break-all; color: #2563eb;">${verificationUrl}</p>
        <p style="font-size: 13px; color: #6b7280;">
          Este enlace es de un solo uso y vence en ${expiresInLabel}. Si no creaste esta cuenta, puedes ignorar este mensaje.
        </p>
      </div>
    `,
    text: [
      `Hola ${fullName},`,
      '',
      'Gracias por registrarte en Karsys. Para activar tu cuenta y poder iniciar sesión, abre el siguiente enlace:',
      verificationUrl,
      '',
      `Este enlace es de un solo uso y vence en ${expiresInLabel}. Si no creaste esta cuenta, puedes ignorar este mensaje.`,
    ].join('\n'),
  };
}
