import { html } from '@nestjs/mail';
import type { PasswordResetContext, RenderedMailTemplate } from '../mail.types.js';

export function renderPasswordResetTemplate(
  context: PasswordResetContext,
): RenderedMailTemplate {
  const { fullName, resetUrl, expiresInLabel } = context;

  return {
    subject: 'Restablece tu contraseña en Karsys',
    html: html`
      <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 560px; margin: 0 auto; line-height: 1.5;">
        <h2 style="color: #111827;">Restablece tu contraseña</h2>
        <p>Hola ${fullName},</p>
        <p>
          Recibimos una solicitud para restablecer la contraseña de tu cuenta en <strong>Karsys</strong>.
          Haz clic en el siguiente botón para elegir una nueva contraseña:
        </p>
        <p style="margin: 24px 0;">
          <a
            href="${resetUrl}"
            style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600;"
          >
            Restablecer contraseña
          </a>
        </p>
        <p>Si el botón no funciona, copia y pega este enlace en tu navegador:</p>
        <p style="word-break: break-all; color: #2563eb;">${resetUrl}</p>
        <p style="font-size: 13px; color: #6b7280;">
          Este enlace es de un solo uso y vence en ${expiresInLabel}. Si no solicitaste este cambio,
          puedes ignorar este mensaje y tu contraseña seguirá igual.
        </p>
      </div>
    `,
    text: [
      `Hola ${fullName},`,
      '',
      'Recibimos una solicitud para restablecer la contraseña de tu cuenta en Karsys. Abre el siguiente enlace para elegir una nueva contraseña:',
      resetUrl,
      '',
      `Este enlace es de un solo uso y vence en ${expiresInLabel}. Si no solicitaste este cambio, puedes ignorar este mensaje.`,
    ].join('\n'),
  };
}
