import { html } from '@nestjs/mail';
import type { RenderedMailTemplate, StaffInvitationContext } from '../mail.types.js';

export function renderStaffInvitationTemplate(
  context: StaffInvitationContext,
): RenderedMailTemplate {
  const { fullName, username, setPasswordUrl, expiresInLabel } = context;

  return {
    subject: 'Tu cuenta de Karsys está lista',
    html: html`
      <div style="font-family: Arial, Helvetica, sans-serif; color: #1f2937; max-width: 560px; margin: 0 auto; line-height: 1.5;">
        <h2 style="color: #111827;">Bienvenido a Karsys</h2>
        <p>Hola ${fullName},</p>
        <p>
          Se creó tu cuenta de personal en <strong>Karsys</strong> con el usuario
          <strong>${username}</strong>. Elige tu contraseña para entrar:
        </p>
        <p style="margin: 24px 0;">
          <a
            href="${setPasswordUrl}"
            style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600;"
          >
            Elegir contraseña
          </a>
        </p>
        <p>Si el botón no funciona, copia y pega este enlace en tu navegador:</p>
        <p style="word-break: break-all; color: #2563eb;">${setPasswordUrl}</p>
        <p style="font-size: 13px; color: #6b7280;">
          Este enlace es de un solo uso y vence en ${expiresInLabel}. Si vence, pide un nuevo enlace
          con «Olvidé mi contraseña».
        </p>
      </div>
    `,
    text: [
      `Hola ${fullName},`,
      '',
      `Se creó tu cuenta de personal en Karsys con el usuario ${username}. Abre el siguiente enlace para elegir tu contraseña:`,
      setPasswordUrl,
      '',
      `Este enlace es de un solo uso y vence en ${expiresInLabel}. Si vence, pide un nuevo enlace con «Olvidé mi contraseña».`,
    ].join('\n'),
  };
}
